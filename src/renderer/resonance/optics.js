// Атлас мягкого света и рисованных фонарей. Без размытия всей сцены в кадре.
function surface(w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  return c.getContext('2d');
}
function bloom(ink){
  const c=surface(192,192),gradient=c.createRadialGradient(96,96,0,96,96,96);
  for(const [at,alpha] of [[0,'ff'],[.12,'ce'],[.34,'60'],[.62,'1b'],[1,'00']])
    gradient.addColorStop(at,ink+alpha);
  c.fillStyle=gradient;c.fillRect(0,0,192,192);
  return c.canvas;
}
function lamp(){
  const c=surface(80,148),f=c.createRadialGradient(40,68,4,40,59,46);
  f.addColorStop(0,'#ffffbc');f.addColorStop(.45,'#ffc053');f.addColorStop(.91,'#fe4321');f.addColorStop(1,'#a31b22');
  c.beginPath();c.roundRect(6,14,68,86,26);c.fillStyle=f;c.fill();
  c.save();c.clip();c.fillStyle='#92133168';
  for(let i=0;i<14;i++)c.fillRect(0,14+i*6.6,80,1.3);
  c.restore();c.fillStyle='#220e20';
  for(const y of [10,95])c.fillRect(21,y,38,7);
  c.fillRect(38,99,4,13);c.fillStyle='#f04e38';c.fillRect(37,111,6,24);
  c.fillStyle='#ffcb58';c.fillRect(36,111,8,4);
  return c.canvas;
}
export function optics(g){
  const lights=new Map(),lantern=lamp();
  function glow(ink,x,y,rx,ry,alpha){
    if(rx<=0||ry<=0||alpha<=.002)return;
    if(!lights.has(ink))lights.set(ink,bloom(ink));
    const prev=g.globalAlpha;
    g.globalAlpha=prev*Math.min(1,alpha);
    g.drawImage(lights.get(ink),x-rx,y-ry,rx*2,ry*2);g.globalAlpha=prev;
  }
  function air(t,w,h,quality,beat,surge){
    const u=h/1000;
    for(let i=0;i<(quality>1?11:4);i++){
      const d=(i*1.6524+.012*t+7)%1;
      const x=w*(.6+d*.38),y=h*(.28+Math.sin(d*8+i*12.98)*.044+i*.006);
      const s=u*(4+(i%4)*2),wing=s*(.25+.39*Math.sin(i+4*t));
      g.strokeStyle='#4d1528b5';g.lineWidth=Math.max(.7,s*.14);g.beginPath();
      g.moveTo(x-s,y-wing);g.quadraticCurveTo(x-s*.32,y-wing,x,y);
      g.quadraticCurveTo(x+s*.36,y-wing*.45,x+s,y-wing*.89);g.stroke();
    }
    if(!quality)return;
    for(let i=0;i<(quality>1?6:3);i++){
      const x=w*[.045,.942,.979,.073,.021,.905][i],y=h*[.165,.215,.287,.208,.26,.154][i];
      const size=u*[39,35,42,27,24,20][i],a=.062*Math.sin(.93*t+i*8.227);
      g.save();g.translate(x,y*.41);g.rotate(a);
      g.fillStyle='#201021';g.fillRect(-.72,0,1.44,y*.59);
      g.translate(0,y*.59);glow('#ff5426',0,size*.68,size*2.35,size*2.6,.6+.26*beat);
      g.drawImage(lantern,-size/2,0,size,size*1.85);g.restore();
    }
    const count=[0,28,66,119][quality];
    for(let i=0;i<count;i++){
      const z=(.5+.5*Math.sin(i*12.819)),a=t*.82+i*4.29;
      const s=(1.1+z*z*5.6)*u;
      const x=w*((i*.6377+t*(.014+.021*z)+.011*Math.sin(a)+5)%1);
      const q=(i*.3881+t*(.032+z*.044)+5)%1;
      const y=q*h*.91;
      g.globalAlpha=(.46+z*.34)*Math.sin(q*Math.PI);
      if(i%3===0){
        g.fillStyle=i%2?'#ff603c':'#ffc99b';g.beginPath();
        g.ellipse(x,y,s,s*(.09+.39*Math.abs(Math.cos(a))),a,0,Math.PI*2);g.fill();
      }else{
        g.fillStyle='#fff0bb';g.fillRect(x,y,s*.49,s*.49);
        if(quality===3)glow('#ff7537',x,y,s*2.35,s*2.35,.61+.23*surge);
      }
    }
    g.globalAlpha=1;
    for(let i=0;i<(quality>1?36:14);i++){
      const z=(i*.8424)%1,x=w*((i*.618+t*.004+8)%1),y=h*(.647+.32*z*z);
      const s=(3+z*z*14)*u,angle=.06*Math.cos(i+t*2);
      g.save();g.translate(x,y+Math.sin(i+t*2)*s*.13);g.rotate(angle);
      glow('#ff4c18',0,-s*.55,2.4*s,2.4*s,.49+beat*.31);
      g.fillStyle='#ff5d21';g.fillRect(-s*.55,-s*1.07,s*1.1,s);
      g.fillStyle='#ffde75';g.fillRect(-s*.39,-s,s*.78,s*.86);
      g.fillStyle='#340e27';g.fillRect(-s*.7,-s*.22,s*1.4,s*.24);
      glow('#ff6822',0,s*1.36,s*1.14,s*3,.74);
      for(let j=0;j<7;j++){
        g.fillStyle=j%3?'#ffc4787b':'#ff6237';
        const k=s*(.31+.12*Math.sin(i+j*3+t*4));
        g.fillRect(-k,s*.14+j*s*.27,k*2,.09*s);
      }
      g.restore();
    }
  }
  return {glow,air};
}
