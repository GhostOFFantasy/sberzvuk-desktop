'use strict';
window.NovaIssue=(()=>{
 const image=name=>{if(typeof Image==='undefined')return {};const img=new Image();img.src='assets/sugar/'+name;return img};
 const agata=()=>window.Custom?.s?.design==='agata';
 const mark=name=>{const img=new Image();img.src='assets/agata065/Agata-'+name+'.svg';return img};
 const marks={};
 function seals(){
  const key=agata()?'agata':'classic';
  return marks[key]??=(agata()?{icon:mark('Compact'),stamp:mark('Stamp')}:{icon:image('Sugar.svg'),stamp:image('Sugar-Stamp.svg')});
 }
 const portrait=()=>agata()?'assets/agata065/look-'+outfit()+'.webp':'assets/sugar/look-'+outfit()+'.webp';
 let sheet;
 function outfit(){
   try{
     if(agata()){const id=JSON.parse(localStorage.getItem('nova.agata065.light'))?.index;return [0,1,2,3].includes(id)?String(id):'0'}
     const id=localStorage.getItem('nova.outfit');return /^[0-3]$/.test(id)?id:'0'}catch{return '0'}
 }
 function signing(){
   const id=portrait();
   if(sheet?.look===id)return;
   if(agata()){sheet=new Image();sheet.src=id}else sheet=image('signing-'+outfit()+'.webp');sheet.look=id;
 }
 const clamp=x=>Math.min(1,Math.max(0,x)),ease=x=>clamp(x)**2*(3-2*clamp(x));
 function issue(stats,year){
  const tracks=stats.topTracks.slice(0,3).map(({track,plays})=>({name:track.title||'Без названия',artist:artistsText(track.artists||[]),plays}));
  const long=stats.activeDays>=3&&stats.lastMs-stats.firstMs>=86400000*7;
  const discoveries=stats.newestArtists.filter(a=>a.firstMs>stats.firstMs).slice(0,3).map(a=>{
   const counts=new Map();
   for(const e of stats.events)if(e.track.artists?.some(p=>String(p.id||p.title)===String(a.id))){
     const m=new Date(e.playedMs).getMonth();counts.set(m,(counts.get(m)||0)+1)
   }
   const peak=[...counts].sort((a,b)=>b[1]-a[1]);
   const month=long&&peak.length>1&&peak[0][1]>(peak[1]?.[1]||0)?new Date(year,peak[0][0],1).toLocaleDateString('ru-RU',{month:'long'}):'';
   return {name:a.title||a.name||'Исполнитель',artist:long?'Впервые в истории · '+new Date(a.firstMs).toLocaleDateString('ru-RU',{day:'numeric',month:'long'}):'В доступной истории',month};
  });
  return {year,tracks,discoveries,mini:!long,plays:stats.plays,hit:tracks[0].name};
 }
 const size=1120;
 function draw(canvas,release,side=0,time=10){
  const {icon,stamp}=seals();
  const {year,tracks,discoveries,mini,hit}=release,finish=side===3,open=side===0;
  const c=canvas.getContext('2d',{alpha:false});
  if(!c)return;
  c.setTransform(canvas.width/size,0,0,canvas.height/size,0,0);
  const grad=(x,y,u,v,...colors)=>{const g=c.createLinearGradient(x,y,u,v);colors.forEach((s,i)=>g.addColorStop(i/(colors.length-1),s));return g};
  const box=(x,y,w,h,r,col,stroke=false)=>{c.beginPath();c.roundRect(x,y,w,h,r);if(stroke){c.lineWidth=3;c.strokeStyle=col;c.stroke()}else{c.fillStyle=col;c.fill()}};
  const disk=(x,y,r,col)=>{c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()};
  const text=(s,x,y,px,weight,col,max=999)=>{
   c.font=weight+' '+px+'px "Segoe UI",sans-serif';c.fillStyle=col;
   let v=String(s);if(c.measureText(v).width>max){while(v.length>1&&c.measureText(v+'…').width>max)v=v.slice(0,-1);v+='…'}
   c.fillText(v,x,y)
  };
  const [navy,cream,pink,mint]=agata()?['#141318','#fff1d2','#e1b06b','#efe2cc']:['#181934','#ffefce','#ff977d','#82ecdd'],accent=side===2?mint:pink;
  box(0,0,size,size,0,agata()?grad(0,0,size,1000,navy,'#473a2b','#98734d','#181619'):grad(0,0,size,1000,navy,'#493764','#be625e','#271e46'));
  for(let i=0;i<42;i++){
   c.beginPath();c.moveTo(-50,110+i*20);c.bezierCurveTo(470,140+i*18,535,855-i*14,1230,250-i*8);
   c.strokeStyle=i%4?'#ffe9b530':'#ffd0967c';c.lineWidth=1.6;c.stroke();
  }
  text('Z V U K   N O V A     /     '+(mini?'МИНИ-ВЫПУСК':'ГОД НА РЕПИТЕ'),72,83,23,800,cream);
  text(year,55,330,finish?229:261,900,cream);
  if(!finish&&icon.naturalWidth)c.drawImage(icon,744,64,288,288);
  const ins=finish?ease((time-2.45)/1.2):open?ease(time/.97):1;
  c.save();c.translate(0,(1-ins)*(finish?-49:126));c.translate(560,707);c.rotate(-.048*(1-ins));c.translate(-560,-707);
  c.shadowBlur=42;c.shadowOffsetY=25;c.shadowColor='#080c22bb';
  box(59,400,1002,662,47,grad(110,324,926,982,'#ffffffaa','#231631a6','#75618c94','#191332'));
  c.shadowColor='transparent';
  box(66,407,988,648,43,'#ffece1ab',true);
  box(82,424,956,608,32,'#131729');
  box(100,442,920,487,25,grad(118,458,1010,900,cream,'#f2d6c6','#ffe9bb'));
  box(120,464,84,80,10,navy);
  text(side===2?'Б':'А',139,526,61,900,cream);
  text(side===2?'ОТКРЫТИЯ':mini?'МОЯ КАССЕТА':'НА ПОВТОРЕ',228,518,38,800,navy,453);
  if(open||finish){
   const f=clamp((time-.19)/2.12);
   box(158,574,804,207,96,navy);box(186,607,748,141,70,'#0b0c1a');
   for(const x of [271,849]){
    disk(x,678,81,'#3b3550');disk(x,678,64,cream);disk(x,678,43,navy);
    for(let i=0;i<6;i++){
      const angle=Math.PI*i/3+time*.6;
      disk(x+42*Math.cos(angle),678+42*Math.sin(angle),11,cream)
    }
   }
   for(let j=0;j<37;j++){
     const h=12+94*Math.sin(Math.PI*j/37)*(.25+.75*Math.cos(j*.8+time*.55)**2);
     box(382+9.7*j,678-h/2,5,h,2,j<21?accent:mint)
   }
   text(finish?hit:'Моя музыка',148,847,46,850,navy,796);
   text(finish?tracks[0].artist:'Сторона А  /  Сторона Б',151,894,28,600,navy,796);
   if(finish){
    c.save();c.beginPath();c.rect(657,364,320*ease(f*1.14),210);c.clip();
    c.font='italic 700 100px "Segoe Script",cursive';c.fillStyle='#75345e';c.fillText(agata()?'Агата':'Sugar',663,517,282);
    c.beginPath();c.moveTo(674,543);c.quadraticCurveTo(840,510,956,535);c.strokeStyle='#75345e';c.lineWidth=5;c.stroke();c.restore();
   }
  }else{
    const list=side===2?discoveries:tracks;
    for(let i=0;i<list.length;i++){
     const q=list[i],y=616+i*113;
     c.save();c.globalAlpha=ease((time-i*.37)/.65);
     text('0'+(i+1),136,y,35,800,'#a04744');text(q.name,222,y,42,800,navy,592);
     text(q.artist,224,y+39,27,600,'#433954',674);
     text(side===2?q.month:'× '+q.plays,820,y,26,800,navy,180);
     c.restore()
    }
  }
  text('ZVUK   /   '+year+'     '+(open?'СТЕРЕО':hit),132,995,27,730,cream,759);
  if(stamp.naturalWidth)c.drawImage(stamp,934,955,61,61);
  box(60,405,1000,626,48,grad(0,0,1000,600,'#feffff50','#ffffff00','#ffffff10','#ffffff00','#f7ffff20'));
  c.restore();
  if(finish&&sheet?.naturalWidth){
   const f=Math.min(35,Math.floor(time*15));
   c.save();c.beginPath();c.rect(440,0,655,535-19*ins);c.clip();
   c.translate(300*ins,8*ins);c.scale(1-.28*ins,1-.28*ins);
   c.beginPath();c.rect(475,0,600,542);c.clip();
   if(agata()){
     const k=ease(time/.65);
     c.globalAlpha=k;
     c.drawImage(sheet,550,19+58*(1-k),449,400);
   }else c.drawImage(sheet,(f%6)*400,Math.floor(f/6)*400,400,400,494,-22,563,563);
   c.restore()
  }
 }
 function paint(node,scene,t){
  if(!node||!scene.release)return;
  const {icon}=seals();
  if(scene.side===3)signing();
  const end=scene.side===3?4.12:2.6,k=Math.floor(Math.min(end,t)*24);
  if(node._frame===k&&node._loaded)return;
  node._loaded=icon.naturalWidth&&(scene.side!==3||sheet?.naturalWidth);node._frame=k;
  draw(node,scene.release,scene.side,k/24)
 }
 async function save(release,movie,button,signal){
  if(button.disabled)return;
  button.disabled=true;const original=button.innerHTML;button.textContent='Готовим…';
  let stream;
  try{
   const {icon,stamp}=seals();signing();await Promise.all([icon.decode(),stamp.decode(),sheet.decode()]);
   const c=document.createElement('canvas');c.width=c.height=size;let blob;
   if(movie){
    stream=c.captureStream(24);
    const rec=new MediaRecorder(stream,{mimeType:'video/webm',videoBitsPerSecond:5100000});
    const chunks=[];rec.ondataavailable=e=>chunks.push(e.data);
    const ready=new Promise((ok,fail)=>{rec.onstop=()=>ok(new Blob(chunks,{type:'video/webm'}));rec.onerror=()=>fail(Error('Не удалось записать видео'))});
    const segments=release.discoveries.length?[0,1,2,3]:[0,1,3],start=performance.now();
    rec.start();
    while(!signal.aborted){
     const dt=(performance.now()-start)/1000,idx=Math.floor(dt/4.5);
     if(idx>=segments.length)break;
     draw(c,release,segments[idx],dt%4.5);button.textContent='Запись · '+Math.floor(dt/(4.5*segments.length)*100)+'%';
     await new Promise(ok=>setTimeout(ok,39));
    }
    rec.stop();blob=await ready;
   }else{draw(c,release,3,4.2);blob=await new Promise(ok=>c.toBlob(ok,'image/png'))}
   if(signal.aborted)return;
   const data=await new Promise((ok,fail)=>{const rd=new FileReader();rd.onload=()=>ok(rd.result.split(',')[1]);rd.onerror=fail;rd.readAsDataURL(blob)});
   if(signal.aborted)return;
   const path=await window.__TAURI__.core.invoke('recap_sleeve',{year:Number(release.year),movie,data});
   button.textContent='В «Загрузках» ✓';button.title=path;
  }catch(e){button.textContent='Повторить сохранение';button.title=e.message||String(e);console.warn(e)}
  finally{stream?.getTracks().forEach(x=>x.stop());button.disabled=false;setTimeout(()=>button.innerHTML=original,5500)}
 }
 return {outfit,issue,paint,save,portrait,agata}
})();
