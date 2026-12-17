import {keys,grades,lower,WINDOWS} from './session.js';
import {concert} from './concert.js';
import {optics} from './optics.js';
import {landscape} from './landscape.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const PI=Math.PI,TAU=PI*2;
const palette=[['#5cf5d1','#64bcff','#ffbf62','#ff718b'],['#5cf5d1','#64bcff','#c6a0ff','#ffbf62','#ff718b']];
function previous(v,t){
  let a=0,b=v.length;
  while(a<b){const m=(a+b)>>1;if(v[m]<=t)a=m+1;else b=m}
  return a-1;
}
export function renderer(bg,cv,invalidate=()=>{}){
  let back=null,lastShow=null;
  try{back=concert(bg)}catch(e){console.warn('Сцена Резонанса',e)}
  // Браузер может вывести дорожку раньше следующей композиции тяжёлой сцены.
  // Если режим недоступен, WebView продолжает работу с обычным буфером.
  const g=cv.getContext('2d',{desynchronized:true})||cv.getContext('2d'),{glow,air}=optics(g);
  let w,h,unit,quality=2,last=-1,wasMenu,art=null,nextStage=-1,previousMode,ready=false;
  const reduced=document.body.classList.contains('reduce-motion');
  back?.ready.then(invalidate);
  const press=new Float32Array(5),pulse=new Float32Array(5);
  const litUntil=new Float64Array(5),pending=new Uint8Array(5);
  let surface=null,seen=null,previewTimer;
  const preview={g:0,tip:'Цель  ±'+Math.round(WINDOWS[0]*1000)+' мс'};
  function input(session,k,down,judgement,now){
    // Короткий тап может целиком поместиться между кадрами. Минимальная
    // длительность подсветки не продлевает само нажатие в игровой сессии.
    if(down){litUntil[k]=now+24;pending[k]=1}
    if(!surface||surface.session!==session)return;
    const active=down||pending[k]||now<litUntil[k];
    if(!down&&active&&!judgement)return;
    const {paintKey,paintTarget,paintResult}=surface;
    g.save();
    press[k]=active?1:0;
    paintKey(k);
    if(judgement&&judgement.g<3)paintTarget(k,true);
    if(judgement)paintResult(judgement,0,true);
    g.restore();
  }
  function resize(force=false){
    const box=cv.getBoundingClientRect();
    const W=Math.max(1,box.width),H=Math.max(1,box.height);
    if(w===W&&h===H&&!force)return;
    w=W;h=H;unit=h/900;surface=null;
    const dpr=Math.min(devicePixelRatio,[1,1.4,2,2.4][quality],Math.sqrt([1600000,2450000,4200000,8500000][quality]/(w*h)));
    cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);g.setTransform(dpr,0,0,dpr,0,0);
    const s=Math.min(devicePixelRatio,Math.sqrt([525000,1030000,1800000,3350000][quality]/(w*h)));
    bg.width=Math.round(w*s);bg.height=Math.round(h*s);last=-1;
    if(!back){bg.hidden=true;art=landscape(bg.width,bg.height,quality)}
  }
  const obs=new ResizeObserver(()=>{resize();invalidate()});obs.observe(cv);resize();
  function box(x,y,width,height,r,fill,stroke,lw=1){
    g.beginPath();g.roundRect(x,y,width,height,r);
    if(fill){g.fillStyle=fill;g.fill()}
    if(stroke){g.lineWidth=lw;g.strokeStyle=stroke;g.stroke()}
  }
  function rect(x,y,width,height,ink){g.fillStyle=ink;g.fillRect(x,y,width,height)}
  function linear(y0,y1,...stops){
    const c=g.createLinearGradient(0,y0,0,y1);
    for(let i=0;i<stops.length;i+=2)c.addColorStop(stops[i],stops[i+1]);
    return c;
  }
  function label(txt,x,y,px,fill,bold=700){
    g.textAlign='center';g.textBaseline='middle';g.fillStyle=fill;
    g.font=bold+' '+px+'px "Segoe UI",sans-serif';g.fillText(txt,x,y);
  }
  function diamond(x,y,d,color){
    g.beginPath();g.moveTo(x,y-d);g.lineTo(x+d,y);g.lineTo(x,y+d);g.lineTo(x-d,y);g.closePath();g.fillStyle=color;g.fill();
  }
  function frame(ms,t,s,speed,mode,cinema=false,previewing=false){
    // В паузе сохраняем кадр выступления. Разрешаем перерисовку после
    // изменения размера или возврата из настроек, где была другая камера.
    if(mode==='pause'&&last>=0&&['play','count','pause'].includes(previousMode)){
      previousMode=mode;surface=null;return;
    }
    const changed=last<0||mode!==previousMode||ready!==back?.loaded;
    const fps=!s&&!previewing||quality===0?30:60;
    const interval=1000/fps;
    // Ограничиваем только фон. Дорожка, ввод и музыкальные часы независимы.
    if(!s&&!changed&&(reduced||ms<nextStage-.55))return;
    const menu=!s,m=s?.map,idx=m?previous(m.beats,t):-1;
    const phase=menu?(ms*.0017)%1:idx<0?1+(t-(m.beats[0]||0))*(m.bpm||120)/60:
      (t-m.beats[idx])/((m.beats[idx+1]||m.beats[idx]+60/(m.bpm||120))-m.beats[idx]);
    const beat=clamp(1-(phase-Math.floor(phase))*3.1,0,1)**2;
    if(s!==seen||cinema||mode!==previousMode&&mode==='count'){
      surface=null;seen=s;litUntil.fill(0);pending.fill(0);press.fill(0);
    }
    const boost=!!s&&s.boost>t&&s.boost>0;
    const surge=boost?clamp(Math.min(s.boost-t,t-s.boost+8)*3.2,0,1):0;
    const q=reduced?0:quality;
    const rich=q>=2,ultra=q===3;
    const sample=Math.floor(t*50),f=t*50-sample;
    const env=i=>m?.light?((m.light[4*sample+i]||0)*(1-f)+(m.light[4*sample+i+4]||0)*f)/255:0;
    if(back&&(changed||(!reduced&&ms>=nextStage-.55))){
      ready=back.loaded;
      try{
        lastShow=back.render(ms,t,m,idx,phase,reduced?0:beat,[env(0),env(1),env(2),env(3)],surge,quality,reduced,undefined,cinema);
      }catch(error){
        console.warn('Сцена недоступна',error);back.dispose();back=null;resize(true);
      }
    }
    if(changed||ms>=nextStage-.55)nextStage=changed||ms-nextStage>interval?ms+interval:nextStage+interval;
    const clean=menu&&wasMenu&&last>=0&&!art;
    last=ms;wasMenu=menu;previousMode=mode;
    // В концерте дорожка прозрачна. Достаточно очистить её один раз
    // при смене режима, иначе даже второй экран рисуется на каждом RAF.
    if(clean||cinema&&!menu&&back&&!changed)return;
    g.clearRect(0,0,w,h);
    if(cinema&&!menu&&back)return;
    if(art)g.drawImage(art,0,0,w,h);
    if(art)air(q?ms*.001:0,w,h,q,beat,surge);
    if(menu)return;
    const n=m.lanes,inks=palette[n-4],u=unit;
    const span=Math.min(w*(w/h<1.4?.546:.452),h*(n===5?.793:.735)),L=(w-span)/2,R=L+span;
    const mid=w*.5,cw=span/n,center=k=>L+(k+.5)*cw;
    // Перспектива только в дальней части. Ускорение и скорость непрерывны на стыке.
    const line=h*.791,top=h*.312,reach=line-top,velocity=h*.422*speed;
    const band=velocity*WINDOWS[2],yKey=Math.min(.956*h,Math.max(.908*h,line+band+23*u));
    const noteH=Math.min(cw*.254,29.5*u,velocity*.085),nw=cw*.818;
    const transition=Math.min(.68*reach,Math.max(.413*reach,.4*velocity)),far=reach-transition;
    const project=a=>{
      const d=(a-t)*velocity;
      if(d<transition)return line-d;
      const r=(d-transition)/far;
      return line-transition-far*r/(1+.397*r);
    };
    const look=(transition+far/.603)/velocity;
    const scale=y=>Math.max(.38,1+.582*(y-line)/reach);
    const X=(x,y)=>mid+(x-mid)*scale(y);
    const border=boost?'#ffd786':'#b2baff';
    function strip(x1,x2,a,b,ink){
      g.fillStyle=ink;g.beginPath();g.moveTo(X(x1,a),a);g.lineTo(X(x2,a),a);
      g.lineTo(X(x2,b),b);g.lineTo(X(x1,b),b);g.closePath();g.fill();
    }
    function track(y,thick,ink,pad=0){
      const x=X(L-pad,y);
      rect(x,y-thick*.5,w-2*x,thick,ink);
    }
    function plate(x,y,W,H,fill,stroke,width){
      const a=W*.5,b=H*.5,c=Math.min(b*.76,a*.24);
      g.beginPath();g.moveTo(x-a+c,y-b);g.lineTo(x+a-c,y-b);g.lineTo(x+a,y-b+c);
      g.lineTo(x+a,y+b-c);g.lineTo(x+a-c,y+b);g.lineTo(x-a+c,y+b);g.lineTo(x-a,y+b-c);g.lineTo(x-a,y-b+c);g.closePath();
      if(fill){g.fillStyle=fill;g.fill()}
      if(stroke){g.strokeStyle=stroke;g.lineWidth=width;g.stroke()}
    }
    // Дымчатое стекло и две раздельные направляющие. Линии сходятся точно в точку схода нот.
    strip(L-15*u,R+15*u,top,h,linear(top,h,0,'#0b0a2100',.109,'#10122de7',.33,'#10122dfa',.78,'#080c1afc',1,'#060816'));
    strip(L,R,top,h,linear(top,h,0,'#0e092000',.18,'#090e20cc',.75,'#060918',1,'#141734'));
    for(const d of [-1,1]){
      const x=d<0?L:R;
      strip(x,x+16*d*u,top,h,linear(top,h,0,border+'00',.15,'#544f86',.36,'#222543',.65,'#14172c',.724,border+'cd',.76,'#161b37',1,'#151a36'));
      for(const k of [0,11]){
        const a=x+d*k*u;
        strip(a,a+d*2.3*u,top,h,linear(top,h,0,border+'00',.135,border+'8f',.36,border+'52',.726,'#f7fbff',.9,border+'72',1,border+'00'));
      }
      if(q){
        glow(border,x,line,48*u,131*u,.44+.18*surge);
        for(let i=0;i<10;i++){
          const v=(i*.1+(t*.47%1)+2)%1,y=top+reach*v;
          g.globalAlpha=v;
          strip(x+4*d*u,x+9*d*u,y,y+v*13*u,border);
        }
        g.globalAlpha=1;
      }
    }
    const wall=performance.now();
    pulse.fill(0);
    for(const e of s.fx){
      const age=(wall-e.shownAt)*.001;if(age>.48)continue;
      pulse[e.k]=Math.max(pulse[e.k],Math.exp(-Math.max(0,age)*19)*(e.g===0?1:.72));
    }
    for(let k=0;k<n;k++){
      const c=inks[k],x=L+k*cw,down=s.pressed[k]||pending[k]||wall<litUntil[k];
      pending[k]=0;
      press[k]=down?1:0;
      if(k)strip(x-u,x+u,top,h,linear(top,h,0,'#ffffff00',.22,'#eef7ff39',.7,'#f7eeff45',1,'#d2c6ff0b'));
      strip(x+2*u,x+cw-2*u,top,h,linear(top,h,0,c+'00',.17,c+'0c',.6,c+'15',.73,c+'2b',1,c+'04'));
      if(press[k]>.018){
        g.globalAlpha=press[k];
        strip(x+u,x+cw-u,line-.31*h,h,linear(line-.31*h,h,0,c+'00',.56,c+'49',.61,c+'82',1,c+'08'));
        g.globalAlpha=1;
      }
    }
    for(let i=Math.max(0,idx);i<m.beats.length&&m.beats[i]<t+look;i++){
      const y=project(m.beats[i]),strong=(i-m.offset)%m.bar===0;
      if(y>line-band)continue;
      g.globalAlpha=clamp((y-top)/(.087*h),0,1);
      track(y,(strong?2:1.2)*scale(y)*u,strong?'#dddafa5b':'#e3dfff32');
      if(strong)for(const x of [L-6*u,R+6*u])diamond(X(x,y),y,4*u*scale(y),border);
    }
    g.globalAlpha=1;
    // Засечки на рельсах соответствуют фактическим границам окна оценки.
    strip(L,R,line-band,line+band,linear(line-band,line+band,0,'#bfcaff0c',.5,'#cedeff26',1,'#adc4ff0b'));
    for(const y of [line-band,line+band]){
      track(y,u,'#c8d5ff36');
      for(const x of [L-6*u,R+6*u])rect(X(x,y)-7*u,y-u,14*u,2*u,'#eef4ff9a');
    }
    function paintTarget(k,instant=false){
      const x=center(k),c=inks[k],peak=instant?1:pulse[k],H=noteH*(1.36+.095*peak),p=Math.max(press[k],peak*.75);
      plate(x,line+5*u,nw+8*u,H+6*u,'#090a1e','#101222',3*u);
      plate(x,line,nw+8*u,H+4*u,'#10172c',c,2.2*u);
      plate(x,line,nw-3*u,H-5*u,p>.32?c:c+'39',c+'aa',1.5*u);
      if(rich)glow(c,x,line,cw*.66,49*u,.32+p*.54);
      if(instant)rect(x-nw*.5,line-1.55*u,nw,3.1*u,'#fff');
    }
    for(let k=0;k<n;k++)paintTarget(k);
    track(line,7*u,'#09091cac',14*u);track(line,3.1*u,'#ffffff',14*u);
    for(const d of [-1,1]){
      const x=d<0?L:R;
      glow(border,x,line,52*u,39*u,.7+.19*beat);
      for(const k of [14,24]){
        g.beginPath();g.moveTo(x+d*(k+10)*u,line-12*u);g.lineTo(x+d*k*u,line);g.lineTo(x+d*(k+10)*u,line+12*u);
        g.lineWidth=3.5*u;g.lineJoin='round';g.lineCap='round';g.strokeStyle=k===14?'#fff':border;g.stroke();
      }
    }
    const notes=s.notes,first=lower(notes,t-6.5),lastNote=lower(notes,t+look+.04);
    for(let i=first;i<lastNote;i++){
      const a=notes[i];if(!a.hold||a.state>1)continue;
      const start=a.state===1?line:project(a.t),rel=project(a.t+a.hold),end=Math.max(top,rel);
      if(start<top||start<=end)continue;
      const x=center(a.lane),c=inks[a.lane],width=nw*.49,active=a.state===1;
      strip(x-width/2,x+width/2,end,start,linear(end,start,0,c+(end<=top?'00':'60'),.22,c+'69',1,c+(active?'de':'a6')));
      for(const d of [-1,1]){
        const b=x+d*width/2;
        strip(b-d*u,b+d*u,end,start,c);
      }
      if(a.contour?.length>1){
        g.strokeStyle='#fff';g.lineWidth=1.9*u;g.beginPath();
        for(let j=0;j<a.contour.length;j++){
          const y=project(a.t+.032*j);
          if(y>start)continue;if(y<end)break;
          g.lineTo(X(x+clamp(a.contour[j]/12,-1,1)*width*.39,y),y);
        }
        g.stroke();
      }else strip(x-1.5*u,x+1.5*u,end,start,'#ffffffab');
      if(rel>top)plate(X(x,end),end,width*1.22*scale(end),8*u*scale(end),'white',c,1.5*u);
    }
    for(let i=lastNote-1;i>=first;i--){
      const a=notes[i];if(a.state>1)continue;
      const k=a.lane,y=a.state===1?line:project(a.t),c=inks[k];
      if(y<top||y>line+band+velocity*.028)continue;
      const d=scale(y),x=X(center(k),y),W=nw*d,H=noteH*d,U=u*d;
      const delta=a.state===1?0:Math.abs(a.t-t),inTime=delta<=WINDOWS[2],near=delta<=WINDOWS[0];
      g.globalAlpha=clamp((y-top)/(.055*h),0,1);
      if(a.chord&&notes[i-1]?.t===a.t&&notes[i-1].state===0)rect(x,y-U,X(center(notes[i-1].lane),y)-x,2*U,'#fff7d9ee');
      if(rich)glow(c,x,y,W*.96,H*(inTime?3:1.79),inTime?.55:.24);
      if(ultra)strip(center(k)-nw*.37,center(k)+nw*.37,y-1.44*H,y,linear(y-H*1.44,y,0,c+'00',1,c+'63'));
      plate(x,y+U*4,W+U,H+U*2,'#06091a','#030515',2*U);
      plate(x,y+U*3,W,H,c);
      plate(x,y+U*3,W,H,'#080d26a6');
      plate(x,y,W,H,linear(y-H*.5,y+H*.5,0,'#fff',.11,c,.49,c,.52,c+'dc',1,c),near?'#ffffff':c,near?2*U:U);
      plate(x,y-H*.21,W*.89,H*.29,linear(y-H*.37,y,0,'#ffffffca',1,'#ffffff12'));
      rect(x-W*.403,y+H*.27,W*.806,H*.105,'#05091f45');
      for(const side of [-1,1]){
        rect(x+side*W*.36-U,y-H*.28,U*2,H*.56,'#17143580');
        if(inTime)rect(x+side*W*.49-4*U,y-1.63*U,8*U,3.26*U,'white');
      }
      if(a.chord)diamond(x,y,H*.293,'#171331');
      else if(a.hold){
        g.beginPath();g.moveTo(x-H*.26,y+H*.13);g.lineTo(x,y-H*.14);g.lineTo(x+H*.26,y+H*.13);
        g.strokeStyle='#191635';g.lineWidth=2.7*U;g.stroke();
      }else rect(x-W*.142,y-1.41*U,W*.284,2.82*U,'#11152fac');
      if(near&&rich)glow('#ffffff',x,y,W*.61,H*.45,.38);
    }
    g.globalAlpha=1;
    function paintKey(k){
      const x=X(center(k),yKey),c=inks[k],p=press[k],z=yKey+p*4*u,H=Math.min(40*u,cw*.39),W=Math.min(cw*.67,91*u);
      plate(x,yKey+5*u,W,H,'#060915',c+'70',u);
      plate(x,z,W,H,p>.35?c:'#191c32',c,1.7*u);
      label(keys[k].slice(-1),x,z-u,Math.min(23*u,H*.61),p>.35?'#0c1323':c,850);
    }

    for(let k=0;k<n;k++)paintKey(k);
    for(const e of s.fx){
      const age=Math.max(0,(wall-e.shownAt)/370);if(age>1)continue;
      const x=center(e.k),c=inks[e.k];
      g.globalAlpha=(1-age)**2;
      if(rich){
        glow(c,x,line,cw*1.15,87*u,1);glow('#ffffff',x,line,cw*.85,10*u,1);
        g.lineWidth=2*u;g.strokeStyle=c;g.beginPath();g.ellipse(x,line,cw*(.32+.34*age),u*(10+33*age),0,0,TAU);g.stroke();
      }
      if(q>0)for(let i=0;i<(ultra?24:rich?12:5);i++){
        const d=Math.sin(i*15.51+e.k),v=.28+.73*(i*.719%1);
        const px=x+d*age*v*105*u,py=line+u*(118*age*age-age*(108+135*v));
        if(ultra&&i%3===0){
          g.fillStyle=c;g.beginPath();
          g.ellipse(px,py,6*u,2*u,age*8+i*12,0,TAU);g.fill();
          glow(c,px,py,14*u,12*u,.4);
        }else diamond(px,py,(1.9+v*1.8)*u,i%2?c:'white');
      }
    }
    g.globalAlpha=1;
    function paintResult(recent,age,instant=false){
      const y=h*.582-(q?age*9*u:0);
      const x=R+(w-R)*.5;
      const size=Math.min(u*26,(w-R)*.132);
      const color=['#fff0ae','#93ffe2','#ffd89e','#ff8994'][recent.g];
      // При двух нажатиях подряд убираем предыдущий текст на прозрачном слое.
      if(instant&&back)g.clearRect(x-size*3.31,y-size*.88-9*u,size*6.62,size*2.47+9*u);
      g.globalAlpha=Math.min(1,(1-age)*3.8);
      box(x-size*3.27,y-size*.82,size*6.54,size*2.35,size*.33,'#100c20cf');
      label(recent.tip&&recent.g===3?recent.tip:grades[recent.g],x,y,size,color,820);
      const sub=Number.isFinite(recent.ms)?Math.abs(recent.ms)<13?'Точно в центр':(recent.ms<0?'Рано  ':'Поздно  ')+Math.abs(recent.ms)+' мс':recent.g===3?'Следующая нота':recent.tip;
      if(sub)label(sub,x,y+size*.92,size*.5,'#fff6ef',650);
      g.globalAlpha=1;
    }
    surface={session:s,paintKey,paintTarget,paintResult};
    if(s.last&&wall-s.last.shownAt<570)paintResult(s.last,clamp((wall-s.last.shownAt)/570,0,1));
    if(mode==='count'){
      // Первый частичный вывод между кадрами может потребовать подготовку
      // буфера в WebView. Показываем подсказку этим же путём ещё при отсчёте.
      if(changed&&!s.last){
        clearTimeout(previewTimer);
        previewTimer=setTimeout(()=>{
          if(previousMode!=='count'||surface?.session!==s||s.last)return;
          g.save();surface.paintResult(preview,0,true);g.restore();
        },0);
      }else if(!s.last)paintResult(preview,0);
      const x=L/2,y=h*.565,font=Math.min(15*u,L/14);
      box(x-6.75*font,y-font*1.76,font*13.5,font*3.4,font*.7,'#120c1de6');
      label('ЦЕНТР НОТЫ',x,y-.62*font,font,'#ffc586',750);
      label('НА БЕЛОЙ ЛИНИИ',x,y+.61*font,font,'#fff4dd',760);
    }
  }
  return {frame,input,reduced,fit(id){back?.fit(id);last=-1;invalidate()},get show(){return lastShow},get stage(){return !!back},
    steady(v){back?.setSteady(v);last=-1;invalidate()},quality(v){if(quality!==v){quality=v;resize(true);invalidate()}},
    dispose(){clearTimeout(previewTimer);surface=null;obs.disconnect();back?.dispose();art=null}};
}

