const {sin,cos,abs,min,max,hypot,floor,ceil,exp,PI,pow,round,sqrt}=Math,tau=PI*2;
const sat=x=>min(1,max(x,0)),mix=(a,b,f)=>a+(b-a)*f,smooth=f=>sat(f)**2*(3-2*sat(f)),ease=(a,b,v)=>smooth((v-a)/(b-a)),peak=(v,w)=>exp(-((v/w)**2));
let seed=78;
const rng=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296),choose=a=>a[floor(rng()*a.length)];
const W=1440,H=W/3.34;
function canvas(w,h,ratio=1){let el=document.createElement('canvas');el.width=ceil(w*ratio);el.height=ceil(h*ratio);let c=el.getContext('2d');c.scale(ratio,ratio);return c}
function rect(c,x,y,w,h,tone,r=0){c.fillStyle=tone;if(!r)c.fillRect(x,y,w,h);else{c.beginPath();c.roundRect(x,y,w,h,r);c.fill()}}
function grad(g,arr){arr.forEach((v,i)=>Array.isArray(v)?g.addColorStop(...v):g.addColorStop(i/(arr.length-1),v));return g}
function linear(c,x,y,u,v,...arr){return grad(c.createLinearGradient(x,y,u,v),arr)}
function vert(c,y,v,...arr){return linear(c,0,y,0,v,...arr)}
function disk(c,x,y,r,tone){c.fillStyle=tone;c.beginPath();c.arc(x,y,r,0,tau);c.fill()}
function glow(c,x,y,rx,ry,col,p=.5){c.save();c.globalAlpha*=p;c.translate(x,y);c.scale(rx,ry);let g=grad(c.createRadialGradient(0,0,0,0,0,1),[col,[.31,col+'86'],[.68,col+'1a'],col+'00']);rect(c,-1,-1,2,2,g);c.restore()}
function path(c,pts,color,w=0){c.beginPath();c.moveTo(...pts[0]);for(let k=1;k<pts.length;k++){let a=pts[k];if(a.length===2)c.lineTo(...a);else if(a.length===4)c.quadraticCurveTo(...a);else c.bezierCurveTo(...a)}if(w){c.strokeStyle=color;c.lineWidth=w;c.stroke()}else{c.closePath();c.fillStyle=color;c.fill()}}
function line(c,x,y,X,Y,col,w=1){path(c,[[x,y],[X,Y]],col,w)}
function blit(c,img,x=0,y=0,w=W,h=H){c.drawImage(img.canvas||img,x,y,w,h)}
function waitFrame(){return new Promise(r=>requestAnimationFrame(r))}

const mark=new Image();mark.src='assets/agata065/Agata-Compact.svg';
const floorX=970,van=190,colors=['#4bf0e9','#79acff','#ff7baa','#ffbe65'],keyNames=['D','F','J','K'];
const taps=[-1e3,-1e3,-1e3,-1e3],hits=new Set();
let audience=null,lights=null;
function ring(c,x,y,r,t,w,start=0,end=tau){c.beginPath();c.arc(x,y,r,start,end);c.strokeStyle=t;c.lineWidth=w;c.stroke()}
function stadium(){
 seed=51;
 let c=canvas(W,H,1.3);
 rect(c,0,0,W,H,vert(c,0,H,'#0a0a23','#28245b','#772157','#271032','#070722'));
 glow(c,floorX,157,680,360,'#a32a94',.58);glow(c,721,130,300,215,'#0987c2',.62);glow(c,1280,120,326,288,'#fc3166',.53);
 for(let k=0;k<700;k++)disk(c,400+1040*rng(),rng()*206,rng()**2*1.1,choose(['#ffe499a0','#fffcc9a9','#ffffff4e']));
 for(let dr of [-1,1]){
  c.save();c.translate(floorX,175);c.scale(dr,1);
  let ray=(u,z,d)=>[u,z-u*u*d/1e4];
  for(let n=0;n<3;n++){
   let f=1.5+1.3*n;
   for(let j=0;j<620;j++){
    let u=j+130,y=-44+n*32;
    if(j%2===0)line(c,...ray(u,y,f),...ray(u,y+44,f),'#100b26c9',3.3);
    if(j%3===0)for(let k=1;k<7;k++){
     let [x,v]=ray(u,y+k*5+5*rng(),f);rect(c,x,v,1+rng(),1+rng(),choose(['#ffe59788','#c8e8ff43','#a18eca85','#ff85bccc','#e7c7ff70']))
    }
   }
   for(let h of [0,1.7,5]){
    let pts=[];for(let u=80;u<740;u+=10)pts.push(ray(u,-44+n*32+h,f));
    path(c,pts,h===0?'#372445':h===5?'#150d35':dr===1?'#ff8b89':'#75d7ff',h===1.7?1.63:4);
   }
  }
  for(let n=0;n<4;n++){
    let x=114+n*49,y=-80+n*14;
    path(c,[[x,y],[x+42,y-10],[x+42,37],[x,30]],'#100f2b');
    for(let i=1;i<40;i+=2.25)rect(c,x+i,y+4-i*.2,1.44,-y+18+i*.06,vert(c,y,35,dr>0?'#f569794c':'#02acf785','#20083a','#ac57aa'));
    rect(c,x+39,y-4,2,-y+27,dr>0?'#ff809f':'#9ce5ff')
  }
  for(let n=0;n<3;n++){
    let x=84+n*81,top=n*32-167;
    for(let u of [-5,5])line(c,x+u,46,x+u,top,'#0c0b21',2.8);
    for(let i=top;i<36;i+=12){line(c,x-5,i,x+5,i+10,'#0a0923',1.5);line(c,x+5,i,x-5,i+10,'#0a0923',1.5)}
    for(let z=0;z<6;z++){rect(c,x-5,top+z*13,10,9,'#171333',2);disk(c,x,top+z*13+4,2.1,dr===1?'#ff8985':'#63e2ff')}
  }
  c.restore()
 }
 for(let r=192;r>94;r-=17){
   let a=(r-90)/220;
   ring(c,970,178,r,'#0b0925',8,PI,2*PI);
   ring(c,970,178,r,linear(c,790,0,1130,0,'#52ddeb','#faffff','#ff989b'),1.8,PI,2*PI);
   for(let m=0;m<55;m++){
     let u=PI*(m/55+1);
     if(m%3===0)continue;
     ring(c,970,178,r-5,'#fffedca6',2.8,u,u+PI/98)
   }
 }
 glow(c,970,100,242,217,'#ff5773',.49);
 disk(c,970,110,89,'#190a2e');
 for(let r of [78,81,88,91])ring(c,970,110,r,r>86?'#ff92ab':'#b769a5',r===88?2.45:.83);
 for(let i=0;i<64;i++){
  let a=i*tau/64;ring(c,970,110,84,'#ffedcb',1.9,a,a+.06);
 }
 glow(c,970,110,105,110,'#ff6349',.48);
 blit(c,mark,899,40,142,142);
 for(let y=42;y<178;y+=2.6){let b=sqrt(max(0,70**2-(110-y)**2));rect(c,970-b,y,2*b,.86,'#3113384e')}
 for(let n=0;n<3;n++){
  let w=520+n*88;
  rect(c,970-w/2,179+n*11,w,12,'#150c24');rect(c,970-w/2,179+n*11,w,2,'#ffadbf')
 }
 let a=canvas(W,H,1.2);rect(a,0,213,W,H-213,vert(a,213,330,'#200b29a3','#0e071ae0'));
 for(let n=0;n<8110;n++){
   let v=rng(),x=292+rng()*1170,y=215+v*209,h=1.53+6*v**2;
   let tone=choose(['#0b081b','#1b0e2d','#120928','#100921','#07091b']);
   if(abs(x-970)<55+v*211)continue;
   disk(a,x,y,h,tone);rect(a,x-h*1.35,y+h*.8,h*2.7,h*3,tone,h);
   if(v>.18&&rng()>.73){
    let u=x+(rng()-.5)*8,dy=h*(1+rng()*3);
    line(a,x,y+h*2,u,y-dy,tone,1+h*.49);
    if(rng()<.73)line(a,u,y-dy,u-1.6,y-dy-h*1.4,choose(['#69ffe7','#ffa5a1','#fffcc4','#d0b1fc']),1.2+rng()*1.14)
   }
 }
 audience=a;lights=c
}
function spot(c,x,y,w,z,b,color,k){
 c.save();c.globalAlpha=k;
 let t=linear(c,x,y,w,z,color+'c4',color+'55',color+'00');
 path(c,[[x-3,y],[w-b,z],[w+b,z],[x+3,y]],t);
 path(c,[[x-1,y],[w-b*.36,z],[w+b*.36,z],[x+1,y]],t);
 c.restore();
}
function shine(c,x,y,k,col){
 glow(c,x,y,k*4,k*2.4,col,.72);glow(c,x,y,k*10,3.8,col,.79);
 disk(c,x,y,k*.37,'#fff9e3');
}
const nearX=933,hitY=379;
function road(v,offset){
 const u=.13+.87*v;
 return [floorX+(nearX-floorX)*v+offset*124*u,van+(hitY-van)*v]
}
function prog(t){return (.23/(1.23-min(1.158,t))-.187)/(1-.187)}
function strip(c,a,b,l,r,color){
 path(c,[road(a,l),road(a,r),road(b,r),road(b,l)],color)
}
function stage(c,t,en,phase,items=true,calm=false){
 const timeLight=calm?0:t;
 if(!lights)stadium();
 blit(c,lights);let pulse=exp(-phase*5.7);
 c.save();c.globalCompositeOperation='screen';
 for(let i=0;i<2;i++){
  let s=i*2-1,col=i?'#ff537c':'#42cee6';
  for(let n=0;n<4;n++){
   let x=floorX+s*(134+63*n),y=188+n*5,u=sin(timeLight*.955+1.17*n);
   spot(c,x,y,x+s*(u*310+60),-60,47+en*62,col,.52+pulse*.29);
   spot(c,x,y,x+s*(u*310+60),-60,6,'#ffd3b3',.69);
   shine(c,x,y,6+en*6,col)
  }
  for(let n=0;n<19;n++){
   let f=(n+.1)*.056,x=970+s*(102+f*128);
   let h=(5+en*21+pulse*10)*(1.3+.6*cos(9*f-timeLight*3+sin(f*14))+.3*sin(47*f+timeLight*8));
   rect(c,x,176-h,4,h,vert(c,177,177-h,col+'72',col,'#fff6de'));
  }
  glow(c,970+s*208,186,198,51,col,.42+pulse*.3);
  glow(c,970+s*379,157,321,199,col,.3+en*.21)
 }
 shine(c,1013,85,2.1+2.7*pulse,'#ffd594');
 c.restore();
 blit(c,audience);
 strip(c,0,1.35,-2.36,2.36,'#090d24');
 for(let i=0;i<4;i++){
  strip(c,0,1.35,i-2,i-1,vert(c,van,H,colors[i]+'46',colors[i]+'0d',colors[i]+'4f'));
  strip(c,0,1.25,i-1.54,i-1.46,vert(c,van,410,colors[i]+'3d',colors[i]+'00'));
 }
 for(let j=0;j<10;j++){let v=prog((j+phase)*.125);if(v>1.3)continue;
  strip(c,v,v+.001+v*.01,-2,2,j%2?'#ffffff19':'#ffffff09')
 }
 for(let s of [-1,1]){
  let col=s>0?'#ff6186':'#65efed';
  for(let [r,w,a] of [[2.34,6,col],[2.12,2,col],[2,2.3,'#f4fcff'],[2.26,4,'#40275b']])
    line(c,...road(0,r*s),...road(1.4,r*s),a,w);
  for(let n=0;n<16;n++){let v=(n+phase)/14;v*=v;strip(c,v,v+.013+v*.028,2.16*s,2.23*s,col)}
  let [x,y]=road(1,2.12*s);glow(c,x,y,76,108,col,.45);
 }
 for(let k=-1;k<=1;k++)line(c,...road(0,k),...road(1.29,k),'#c3d6fd80',1.23);
 c.save();c.globalCompositeOperation='screen';
 glow(c,970,190,258,54,'#ff8864',.43+en*.2);shine(c,970,190,9+en*4,'#ffc26c');
 for(let j=0;j<4;j++){
  const color=colors[j];let x=road(1,j-1.5)[0];
  const hot=sat(1-(performance.now()/1e3-taps[j])/.32);
  glow(c,x,hitY,84,54+hot*71,color,.34+hot*.56);
  strip(c,.923,1.061,j-1.94,j-1.06,hot>.68?'#ffffff86':color+'47');
  rect(c,x-54,hitY-3,108,5,color,1.8);rect(c,x-54,hitY-1,108,1.45,'#ffffff');
  if(hot>0){
   spot(c,x,hitY,x,hitY-223*hot,60,color,hot*.92);
   for(let d=0;d<12;d++){
    const a=PI*(.03+.94*d/12),m=(1-hot)*(48+d*7);
    disk(c,x+m*cos(a),hitY-m*sin(a),hot*3.67,color)
   }
  }
 }
 c.restore();
 if(items)for(let z=data.notes.length-1;z>=0;z--){
   let [time,j,hold]=data.notes[z],dist=time-t;
   if(dist>1.86||dist<-.121||hits.has(z))continue;
   let v=prog(1-dist/1.86),[x,y]=road(v,j-1.5),w=(.124+.876*v)*106,h=4+v*12,col=colors[j];
   let u=prog(1-(dist+hold)/1.86);
   if(hold>.1)strip(c,max(u,0),v,j-1.74,j-1.26,col+'91');
   glow(c,x,y,w*1.04,h*2.2,col,.67);rect(c,x-w/2,y-h/2,w,h+1,'#130d27',h*.39);rect(c,x-w/2,y-h/2,w,h,vert(c,y-h/2,y+h/2,'#fff',col,col),h*.39);rect(c,x-w*.45,y-h*.28,w*.9,h*.27,'#fffcf3',h*.16)
 }
 rect(c,0,0,W,H,linear(c,0,0,W,0,'#0b0e22','#0e0e22',[.295,'#0f1026f9'],[.412,'#100d28bb'],[.55,'#1b082400'],[.89,'#100d2200'],'#0b0a2441'))
}


const data={notes:Array.from({length:80},(_,i)=>[i*.203,[0,1,2,1,3,2,0,3,1,2,3,0][i%12],i%7===1?.37:0])};
export async function poster(el){
 await mark.decode();if(!el?.isConnected)return;
 const c=canvas(W,H,1.3);el.prepend(c.canvas);c.canvas.className='nova-stageprint';
 let t=4.82,r=0,last=0;
 function draw(){stage(c,t,.52+.2*sin(t*4),t*2.46%1)}
 function loop(ms){
   if(!el.isConnected||!el.matches(':hover,:focus-visible')||document.hidden){r=0;return}
   if(ms-last>40){t+=min(.05,(ms-last)/1000);last=ms;if(t>13)t=1;draw()}
   r=requestAnimationFrame(loop)
 }
 function start(){if(!r&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&!document.body.matches('.perf-eco,.reduce-motion'))r=requestAnimationFrame(loop)}
 el.addEventListener('pointerenter',start);el.addEventListener('focus',start);draw();
}
