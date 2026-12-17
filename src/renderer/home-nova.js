'use strict';
/* Сцена Новы. Винил, спектр и свет рисуются за героиней, мимика и подсветка —
   поверх прозрачного портрета в его собственных координатах 1536 × 1024. */
window.NovaWallpaper = (() => {
  const { PI, sin, cos, min, max, exp } = Math;
  const TAU = PI * 2;
  const palettes = {
    dawn:   ['#a4fff4','#ffb083','#cfa1ff'],
    gold:   ['#55ffe0','#ff9949','#bd9aff'],
    sunset: ['#86fff7','#ffa253','#ff8ce5'],
    stars:  ['#60faff','#ff9c61','#a594ff'],
    wind:   ['#ffe181','#ff823c','#ff8caa'],
    bloom:  ['#ffe7fa','#ff93db','#84faff'],
    aurora: ['#8affd1','#74ebff','#a7a7ff'],
    rain:   ['#96dfff','#b4a4ff','#728afe'],
  };
  const fract = x => x-Math.floor(x);
  const octave = Array.from({length:17},(_,i)=>52 * 2 ** (i*.5));
  const bands = 96;
  const angles = Array.from({length:bands},(_,i)=>[cos(i*TAU/bands),sin(i*TAU/bands)]);
  function ring(c,x,y,r,color,width,a=0,b=TAU) {
    c.strokeStyle=color; c.lineWidth=width;
    c.beginPath(); c.arc(x,y,r,a,b); c.stroke();
  }
  const heart=new Path2D('M0 29 C-83 -16 -30 -55 0 -23 C26 -60 76 -19 0 29');
  const sticker=new Path2D('M0 -.22 Q.025 -.025 .20 0 Q.024 .024 0 .22 Q-.025 .025 -.20 0 Q-.025 -.024 0 -.22');
  const fringe=new Path2D('M681 285 Q744 333 851 207 Q792 318 732 314 L757 307 Q704 316 681 285 Z M887 178 C866 221 826 238 833 291 Q838 336 860 359 C829 283 874 270 887 178Z');
  const note=new Path2D('M-6 4 V-9 L10 -13 V2 C10 7 1 9 1 4 C1 1 5 -1 7 .1 V-7 L-3 -4 V6 C-3 12 -13 13 -13 8 Q-13 4 -6 4Z');

  // Недвижные бороздки и отражения на отдельном буфере. На каждом кадре
  // поворачиваем только этикетку, блики и деления, а не всю текстуру.
  function record(size) {
    const disc=document.createElement('canvas');
    disc.width=disc.height=size;
    const c=disc.getContext('2d');
    const r=size/2;
    const lacquer=c.createConicGradient(-.46,r,r);
    ['#141229','#4b4187','#161539','#090b25','#1f2246','#4a467c','#0e1030','#110d24','#141229'].forEach((v,i)=>lacquer.addColorStop(i/8,v));
    c.fillStyle=lacquer;
    c.beginPath(); c.arc(r,r,r,0,TAU); c.fill();
    for(let i=0;i<33;i++) {
      ring(c,r,r,r*(.365+i*.019),i%7===0?'#cdd6ff4d':'#acaeff23',r*.005);
    }
    ring(c,r,r,r*.987,'#a89fff85',r*.008);
    ring(c,r,r,r*.32,'#090927',r*.065);
    return disc;
  }
  function vinyl(c,disc,x,y,r,colors,time,pulse,spectrum,energy) {
    const [mint,orange,violet]=colors;
    c.save();
    c.translate(x,y);
    c.scale(r,r);
    c.drawImage(disc,-1,-1,2,2);
    c.save();
    c.rotate(time*1.12);
    for(let k=0;k<2;k++) {
      c.rotate(PI);
      ring(c,0,0,.93,mint+'af',.009,.32,1.4);
      ring(c,0,0,.89,'#ffffff99',.009,.32,.87);
      ring(c,0,0,.82,violet,.008,.32,.5);
      for(let j=0;j<12;j++) ring(c,0,0,.96,'#ffffffbd',.016,1.48+j*.041,1.496+j*.041);
    }
    c.fillStyle=orange;
    c.beginPath(); c.arc(0,0,.305,0,TAU);c.fill();
    ring(c,0,0,.306,'#ffe9f8',.009);
    ring(c,0,0,.266,'#26143e99',.01,0,4.32);
    ring(c,0,0,.266,'#fff3df',.021,4.45,5.86);
    c.fillStyle='#281a3d';
    c.fill(sticker);
    c.scale(.77,.77);
    c.fillStyle='#fffaf3';
    c.fill(sticker);
    c.fillStyle='#17152f';
    c.beginPath();c.arc(0,0,.05,0,TAU);c.fill();
    c.restore();
    c.lineCap='round';
    ring(c,0,0,1.025,mint,.012,time*.37,time*.37+4.25);
    ring(c,0,0,1.025,'#ffe3fc',.012,time*.37+4.32,time*.37+5.75);
    // Соседние частотные полосы образуют три зеркальные пары.
    for(let i=0;i<bands;i++) {
      const [u,v]=angles[i], b=i%32;
      const f=spectrum[b<16?b:31-b];
      const wave=.5+.5*sin(time*2.4+i*.32+2*cos(i*.14-time));
      const length=.02+.085*wave+.19*f+.065*pulse;
      c.globalAlpha=.58+.4*wave;
      c.lineWidth=.022;
      c.strokeStyle=i%24<7 ? orange : i%24<18 ? mint : '#ebdfff';
      c.beginPath();c.moveTo(u*1.09,v*1.09);c.lineTo(u*(1.09+length),v*(1.09+length));c.stroke();
    }
    c.globalAlpha=.25+energy*.35;
    ring(c,0,0,1.36,violet,.007,-time*.27,-time*.27+3.7);
    c.restore();
  }

  // Маски повторяют контуры век нарисованной Новы. Две фазы ве́ка и отдельные
  // ресницы позволяют закрывать каждый глаз независимо, без деформации арта.
  const lids = [
    {
      skin:'M754 401 Q783 395 794 383 Q822 374 849 393 L858 406 Q832 411 808 419 L793 426 Q785 410 754 401Z',
      lash:'M754 399 Q764 402 777 398 Q798 386 819 391 Q839 394 855 406 Q829 394 810 400 Q794 406 783 408Z',
      half:'M754 401 Q793 390 817 393 Q831 394 855 405 Q830 397 818 400 Q776 412 754 401Z',
      tip:'M793 399 L778 389 L784 401 M782 402 L770 394 L776 404',
      color:['#ea876e','#ffb19b'], x:804,y:387
    },
    {
      skin:'M915 369 Q926 332 964 322 L982 311 L980 320 L1001 311 L999 320 L1029 317 L1006 345 Q993 373 956 369 L923 380Z',
      lash:'M919 376 Q939 349 965 345 Q989 344 1000 326 L1028 317 Q1011 334 1002 348 Q987 355 969 353 Q947 353 919 376Z',
      half:'M917 375 Q941 350 960 346 Q989 342 1001 329 L1025 319 Q999 349 971 352 Q947 355 917 375Z',
      tip:'M983 348 L1000 331 L994 347 M973 349 L987 335 L984 350',
      color:['#db7762','#ffb298'],x:957,y:326
    }
  ];
  for (const lid of lids) {
    for (const key of ['skin','lash','half','tip']) lid[key]=new Path2D(lid[key]);
  }
  function eyelid(c,side,closed) {
    const lid=lids[side];
    c.save();
    c.clip(lid.skin);
    if (!closed) {
      const cut = new Path2D();
      cut.moveTo(lid.x-100,lid.y-40);
      cut.lineTo(lid.x+100,lid.y-40);
      cut.lineTo(lid.x+100,lid.y+10);
      cut.lineTo(lid.x-100,lid.y+36);
      cut.closePath();
      c.clip(cut);
    }
    const shade=c.createLinearGradient(0,lid.y,0,lid.y+38);
    shade.addColorStop(0,lid.color[0]);shade.addColorStop(1,lid.color[1]);
    c.fillStyle=shade;
    c.fill(lid.skin);
    c.restore();
    c.fillStyle='#1c0c19';
    c.fill(closed ? lid.lash : lid.half);
    if(closed) c.fill(lid.tip);
  }

  function create(scene, {star,flare,aurora,wind,dust}) {
    const actor=scene.querySelector('.nh-nova');
    const overlay=actor.querySelector('canvas');
    const face=overlay.getContext('2d');
    let disc, w, h, radius, pos, flash=0, flashAt=0, angle=0, age=0;
    let nextBlink=2.6, blink=-1, wink=-1, edge=0, previousBeat=0;
    let targetX=0,targetY=0,panX=0,panY=0;
    const spectrum=new Float32Array(16);
    const stripes=new Path2D('M1093 352 L1187 287 L1194 312 L1099 378 Z');
    const beats=[0,0,0];
    let impact=-2, arcColors, arcTheme;

    function resize(canvas) {
      w=canvas.width;h=canvas.height;
      arcTheme=null;
      const scale=w/canvas.clientWidth;
      const ow=actor.offsetWidth*scale, oh=actor.offsetHeight*scale;
      // Геометрия без анимации входа и смещения указателем.
      pos={ x:actor.offsetLeft*scale-ow*.58, y:actor.offsetTop*scale, sx:ow/1536, sy:oh/1024 };
      overlay.width=Math.max(1,Math.round(ow));
      overlay.height=Math.max(1,Math.round(oh));
      radius=min(h*.352,w*.085);
      edge=max(w*.425,scene.querySelector('.nh-actions').offsetWidth*scale+w*.055);
      const size=Math.ceil(radius*2);
      if(!disc || disc.width!==size) disc=record(size);
    }
    function burst() {
      flash=1;
      flashAt=age;
    }
    function point(x,y) {
      targetX=x;
      targetY=y;
    }
    function smile() {
      if (wink<0) {
        wink=age;
        blink=-1;
        nextBlink=max(nextBlink,age+1.9);
      }
    }
    function reset() {
      targetX=targetY=panX=panY=flash=previousBeat=0;
      blink=wink=-1;
      impact=-2;
      nextBlink=age+2.6;
      actor.style.removeProperty('transform');
      beats.fill(0);
      spectrum.fill(0);
    }
    function advance(dt,level,mid,high,effect,live) {
      const follow=1-exp(-dt*8);
      age+=dt;
      if (wink>=0 && age-wink>.46) wink=-1;
      if (!live) return;
      const tempo=effect==='wind'?1.28:effect==='aurora' || effect==='rain' ? .76 : 1;
      angle+=dt*(1.18+.5*level)*tempo;
      panX+=(targetX-panX)*follow;
      panY+=(targetY-panY)*follow;
      if (flash) flash=max(0,1-(age-flashAt)/1.1);
      if (age>=nextBlink && wink<0) {
        blink=age;
        nextBlink=age+3.3+1.45*(1+cos(angle*2.18));
      }
      if (blink>=0 && age-blink>.155) blink=-1;
      if (Viz.beat>.48 && previousBeat<=.48 && age-impact>.28) impact=age;
      previousBeat=Viz.beat;
      for(let i=0;i<spectrum.length;i++){
        const f=min(1,Viz.spectrumBand(octave[i],octave[i+1])*(1.15+i*.072));
        spectrum[i]+=(f-spectrum[i])*(1-exp(-dt*(f>spectrum[i]?19:7)));
      }
      beats[0]=level; beats[1]=mid; beats[2]=high;
    }

    function stage(c,effect,motion) {
      const colors=palettes[effect], [mint,warm,iris]=colors;
      const [pulse,mid,high]=beats;
      const time=angle;
      const x=max(edge+radius*.95,pos.x+pos.sx*893-h*.765)+panX*h*.037;
      const y=min(h*.45,pos.sy*407)+h*(sin(time*.81)*.015+panY*.024);
      c.save();
      if(effect==='aurora' || effect==='stars') aurora(c,w,h,time,pulse);
      c.globalCompositeOperation='lighter';
      flare(c,x,y,h*.87,iris,.35+pulse*.17);
      flare(c,w*.91,h*.6,h*.58,mint,.16+pulse*.18);
      // Пучки сценического света расходятся за пластинкой.
      c.save();
      c.translate(x,y);
      c.rotate(.09*sin(time*.42));
      for(let i=0;i<15;i++){
        const extent=h*(.76+.33*cos(i*7+time*.51));
        c.rotate(TAU/15);
        c.globalAlpha=.06+.036*cos(time*.7+i*2);
        c.fillStyle=i%2?iris:mint;
        c.beginPath();c.moveTo(0,0);c.lineTo(extent,-extent*.075);
        c.lineTo(extent*.68,extent*.045);c.closePath();c.fill();
      }
      c.restore();
      // Дуги звука. Толщина и амплитуда независимо реагируют на удар и середину.
      c.lineWidth=h*.003;
      const start=w*.26;
      if (arcTheme!==effect) {
        arcTheme=effect;
        arcColors=[mint,iris].map(color=>{
          const track=c.createLinearGradient(start,0,x,0);
          track.addColorStop(0,mint+'00'); track.addColorStop(.77,color); track.addColorStop(1,warm);
          return track;
        });
      }
      for(let i=0;i<9;i++) {
        const k=i/8;
        c.strokeStyle=arcColors[i<5?0:1];
        c.globalAlpha=(i===0||i===8 ? .66 : .29)+.19*mid;
        const amplitude=.07+.075*mid;
        c.beginPath();
        c.moveTo(start,h*(.1+.05*k));
        c.bezierCurveTo(x-h*.52,h*(.16+k*.65+amplitude*sin(time*1.12)),x-h*.71,h*(.77+k*.3+amplitude*sin(time*.84+1)),x,h*.63);
        c.bezierCurveTo(x+h*.55,h*(.57+k*.32),w*.865,h*(.92-k*.24+amplitude*sin(time)),w,h*(.13+.34*k));
        c.stroke();
      }
      // Ноты с разной фазой поднимаются из дорожек. Убираем их, когда
      // промежуток между текстом и пластинкой слишком мал.
      if (w/h>3.55) {
        for(let i=0;i<3;i++){
          const q=fract(time*.162+i/3+.165);
          const alpha=sin(PI*q);
          const nx=x-radius*(1.03+q*.93), ny=h*(.69-.55*q+.055*sin(time*1.6+i));
          c.save();
          c.translate(nx,ny);
          c.rotate(.18+sin(i*.6+time*1.57)*.36);
          const scale=h*(.0021+.0011*mid)*(.5+.54*alpha);
          c.scale(scale,scale);
          c.globalAlpha=alpha*.84;
          c.fillStyle=i===0?mint:i===1?warm:iris;
          c.fill(note);
          c.restore();
        }
      }
      c.globalCompositeOperation='source-over';
      c.globalAlpha=1;
      vinyl(c,disc,x,y,radius,colors,time,pulse,spectrum,mid);
      wind(c,dust,w,h,time,effect,mint,pulse);
      c.globalCompositeOperation='lighter';
      // Разноцветный шлейф с разной скоростью слоёв и всплеск на смене трека.
      for(let i=0;i<20;i++) {
        const p=dust[57+i];
        const q=fract(p.offset+time*(.026+p.layer*.025));
        const a=w*(.32+.72*q)+panX*h*p.layer*.009;
        const b=h*(p.y+.045*cos(time+p.phase))+panY*h*p.layer*.012;
        const v=sin(PI*q);
        c.globalAlpha=v*(.38+.31*p.size);
        if(i%3) star(c,a,b,h*(.009+p.size*.016+high*.012),p.phase*.15+time*.06,i%2?mint:'#fff2e7');
        else {
          c.fillStyle=i%2?iris:warm;
          c.beginPath();c.moveTo(a,b);c.lineTo(a+h*.11,b-h*.08);c.lineTo(a+h*.095,b-h*.05);c.fill();
        }
      }
      // Два световых акцента у правого уха.
      if (w/h>3.18) {
        const ax=pos.x+pos.sx*1166, ay=pos.y+pos.sy*159;
        const kick=.5+.5*sin(time*3.3);
        flare(c,ax,ay,h*.115,mint,.16+.26*pulse);
        c.globalAlpha=.94;
        star(c,ax,ay,h*(.041+.015*kick+.026*high),.16+.08*kick,'#fff5d7');
        star(c,ax+h*.043,ay+h*.044,h*(.02+.013*(1-kick)),-.14,mint);
      }
      // Отдельный импульс из чашки наушников, за рукой, в свободной зоне.
      if (motion && w/h>3.15) {
        const cx=pos.x+pos.sx*1150, cy=pos.y+pos.sy*330;
        for (let i=0;i<3;i++) {
          const p=fract(time*.58+i/3);
          c.globalAlpha=(.46+pulse*.39)*sin(PI*p);
          ring(c,cx,cy,(173+p*206)*pos.sx,i===1 ? mint : '#fff4eb',
            (8-5*p)*pos.sx,-1.04,-.03);
        }
      }
      const beatLife=1-(age-impact)/.72;
      if(beatLife>0 || flash>0) {
        const k=max(beatLife,flash);
        c.globalAlpha=k*.7;
        ring(c,x,y,radius*(1.09+(1-k)*1.26),mint,h*.004);
        if(flash>0) {
          for(let i=0;i<20;i++) {
            const a=i*2.4,d=radius*(1.13+(1-flash)*(1.3+dust[i].speed));
            star(c,x+d*cos(a),y+d*sin(a),h*.026*flash,a,i%2?warm:'#fff');
          }
        }
      }
      c.restore();
      portrait(colors,motion);
    }

    function portrait(colors,motion) {
      if (!face) return;
      const [pulse,mid,high]=beats;
      const time=angle;
      face.setTransform(overlay.width/1536,0,0,overlay.height/1024,0,0);
      face.clearRect(0,0,1536,1024);
      if (!motion) {
        if(wink>=0) expression(face,colors,0,0,0,false);
        return;
      }
      // Только перемещение цельного слоя в такт. Пропорции лица не меняются.
      const nodX=panX*5+2.2*sin(time*1.32);
      const nodY=panY*2+1.5*cos(time*2.15)-pulse*2.5;
      actor.style.transform=`translate3d(${nodX.toFixed(2)}px,${nodY.toFixed(2)}px,0)`;
      expression(face,colors,pulse,mid,high,true);
    }

    function expression(c,colors,pulse,mid,high,live) {
      const [mint,warm]=colors;
      const closing=blink>=0 || wink>=0;
      if(closing) {
        const winkOnly=wink>=0;
        const phase=winkOnly?(age-wink)/.46:(age-blink)/.155;
        const full=phase>.13 && phase<.89;
        eyelid(c,0,full);
        if(!winkOnly) eyelid(c,1,full);
        else {
          const k=sin(phase*PI);
          c.save();
          c.translate(724-61*phase,361-98*phase);
          c.rotate(-.24);
          c.scale(k,k);
          c.globalAlpha=.94;
          c.fillStyle='#ff719b';
          c.fill(heart);
          star(c,-16,-19,10,.12,'#fff');
          c.restore();
        }
      }
      if(!live) return;
      c.save();
      c.globalCompositeOperation='lighter';
      if(!closing) {
        const shimmer=(.5+.5*sin(3.5*age))**5;
        for(const [x,y] of [[827,391],[962,346]]) {
          c.globalAlpha=.48+.4*shimmer;
          star(c,x,y,5+9*shimmer+high*5,.21,'#ffffff');
        }
      }
      // Перелив проходит только внутри двух выделенных прядей.
      const pass=fract(angle*.18)*3;
      if (pass<1) {
        const u=660+pass*308;
        c.save();
        c.clip(fringe);
        const sheen=c.createLinearGradient(u-72,240,u+40,288);
        sheen.addColorStop(0,'#93f9ff00');
        sheen.addColorStop(.53,'#ffffffdc');
        sheen.addColorStop(1,'#8ce6ff00');
        c.fillStyle=sheen;
        c.globalAlpha=(.55+.36*high)*sin(PI*pass);
        c.fillRect(670,167,227,200);
        c.restore();
      }
      // Ходовые огни по дуге и полоска светодиодов на правой чашке.
      const scan=fract(angle*.38);
      c.save();
      c.beginPath();c.moveTo(665,243);c.bezierCurveTo(717,112,918,47,1052,189);
      c.strokeStyle=mint;c.globalAlpha=.28+.43*pulse;c.lineWidth=12;
      c.lineCap='round';c.setLineDash([36,1000]);c.lineDashOffset=-520*scan;
      c.stroke();c.restore();
      flare(c,997,715,91,mint,.1+.65*pulse);
      flare(c,1157,336,195,warm,.1+.32*pulse);
      flare(c,1067,353,116,mint,.09+.33*mid);
      c.save();c.clip(stripes);
      for(let i=0;i<9;i++){
        const f=spectrum[2+i];
        c.globalAlpha=.15+f*.6+.13*(1+sin(i*.8+angle*5));
        c.fillStyle='#ffdc80';
        c.fillRect(1096+11*i,285,6,100);
      }
      c.restore();
      for (const [i,x,y] of [[0,1047,444],[1,1004,716],[2,1256,292],[3,533,537],[4,1051,197],[5,924,590]]) {
        const intensity=(.5+.5*sin(angle*2.6+i*1.07))**9;
        if(intensity<.04)continue;
        flare(c,x,y,59,i%2?mint:'#cdbdff',intensity*.62);
        c.globalAlpha=intensity;
        star(c,x,y,18+16*high,.22+intensity*.25,'#fff');
      }
      c.restore();
    }
    return { resize, reset, point, burst, smile, advance, stage, idleFace: effect => portrait(palettes[effect],false), get winking() {return wink>=0;} };
  }
  return {create};
})();

