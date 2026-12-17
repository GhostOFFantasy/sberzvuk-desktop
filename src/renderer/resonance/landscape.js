// «Киноварь». Панорама строится при изменении размера. Высота мира — 1000.
// Вода, туман, воздушная перспектива и реакция на звук считаются отдельно.
const PI=Math.PI,TAU=2*PI;
export function landscape(width,height,quality){
  const scene=document.createElement('canvas');
  scene.width=width;scene.height=height;
  const g=scene.getContext('2d',{alpha:false}),W=width*1000/height,H=1000;
  g.scale(height/1000,height/1000);
  let seed=127;
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const sx=.789*W,sy=329,r=Math.min(153,W*.117);
  const full=quality>1;
  function color(stops,start,end){
    const c=g.createLinearGradient(0,start,0,end);
    stops.forEach(([p,s])=>c.addColorStop(p,s));return c;
  }
  function disk(x,y,a,b,c,rot=0){
    g.beginPath();g.ellipse(x,y,a,b,rot,0,TAU);g.fillStyle=c;g.fill();
  }
  function line(x,y,x1,y1,w,c){
    g.beginPath();g.moveTo(x,y);g.lineTo(x1,y1);g.lineWidth=w;g.strokeStyle=c;g.stroke();
  }
  function poly(ink,...v){
    g.beginPath();g.moveTo(v[0],v[1]);
    for(let i=2;i<v.length;i+=2)g.lineTo(v[i],v[i+1]);
    g.closePath();g.fillStyle=ink;g.fill();
  }
  function glow(x,y,w,h,ink){
    g.save();g.translate(x,y);g.scale(w,h);
    const f=g.createRadialGradient(0,0,0,0,0,1);
    f.addColorStop(0,ink+'ff');f.addColorStop(.33,ink+'8a');f.addColorStop(1,ink+'00');
    g.fillStyle=f;g.fillRect(-1,-1,2,2);g.restore();
  }
  const sky=color([[0,'#1a1230'],[.18,'#5e264d'],[.39,'#d83d48'],[.66,'#ff8153'],[.94,'#ffb477'],[1,'#ffbb7a']],0,655);
  g.fillStyle=sky;g.fillRect(0,0,W,H);
  glow(sx,sy,710,530,'#ff5335');glow(sx,sy,405,380,'#ffbd67');
  glow(sx,sy,r*1.35,r*1.35,'#fff09f');
  disk(sx,sy,r,r,color([[0,'#fffbc9'],[.58,'#ffe7a4'],[1,'#ff985d']],sy-r,sy+r));
  if(full)for(let i=0;i<1000;i++){
    const x=rnd()*W,y=rnd()*322;
    if(Math.hypot(x-sx,y-sy)<r)continue;
    g.globalAlpha=rnd()*.74*(1-y/345);
    disk(x,y,.21+rnd()*.83,.67,'#ffdec6');
  }
  g.globalAlpha=1;
  // Тонкие разорванные полосы облаков.
  for(let j=0;j<68;j++){
    const y=76+rnd()*442,x=rnd()*W,w=35+rnd()*264,co=y<260?'#581435':'#fe6547';
    g.globalAlpha=.07+rnd()*.19;
    for(let k=0;k<11;k++)disk(x+(rnd()-.5)*w,y+rnd()*13,w*(.08+rnd()*.4),.35+rnd()*3,co,-.013);
    disk(x,y+12,w*.6,.98,'#ffcc7b',-.009);
  }
  g.globalAlpha=1;
  function noise(x,i){return Math.sin(x*.027+i)*.3+Math.sin(x*.013+i*9)*.3+Math.sin(x*.007+i*2)*.38+Math.sin(x*.057+i*2)*.18+Math.sin(x*.122)*.064}
  // Склоны с дробным контуром и просветами закатного света.
  function ridge(z,func,top,bottom,trees){
    const step=full?2:4;
    const points=[];
    for(let x=-2;x<W+step;x+=step){
      const y=func(x/W)+noise(x,z)*24+(rnd()-.5)*3.2;
      points.push(x,y);
      if(trees&&rnd()>.22){
        const h=trees*(.14+rnd()**2*.85);
        poly(top,x-h*.23,y+5,x-1,y-h,x+h*.23,y+6);
      }
    }
    poly(color([[0,top],[1,bottom]],420+z*28,646),...points,W,700,0,700);
    if(full)for(let j=4;j<points.length;j+=6){
      const x=points[j],y=points[j+1];
      if(rnd()>.48)line(x,y+2,x+10,y+20,.7,'#ffdbab16');
    }
  }
  ridge(1,x=>450+48*Math.cos(x*14)-68*Math.sin(x*5),'#c74a51','#fd9265',0);
  ridge(2,x=>463+81*Math.cos(x*17+2)-38*Math.cos(x*5),'#a5354a','#f88361',0);
  // Снежная вершина, радиальные скальные грани.
  const peak=.216*W,py=302;
  const edge=(x)=>py+Math.pow(Math.abs(x-peak)/340,.78)*218+noise(x,3)*6;
  let outline=[];
  for(let x=peak-485;x<peak+485;x+=2)outline.push(x,edge(x)+2*rnd());
  const mountain=color([[0,'#4e2245'],[.67,'#9b3b58'],[1,'#ff845f']],py,610);
  poly(mountain,...outline,peak+486,645,peak-485,645);
  for(let j=0;j<175;j++){
    const d=(rnd()-.5)*.8,x=peak+d*148,y=edge(x)+3;
    const w=2+rnd()*11;
    poly(d>0?'#ff875a40':'#2f173939',x,y,x+w,y+5,x+d*252,493+rnd()*64);
    if(Math.abs(d)<.32)poly(d>0?'#ffd3a586':'#f29a9184',x,y-2,x+w,y,x+d*84,335+rnd()*44);
  }
  ridge(3,x=>492+47*Math.sin(x*17)-37*Math.cos(x*12),'#742548','#e56759',5);
  ridge(4,x=>535+25*Math.sin(x*20+5)-66*Math.cos(x*5+.9),'#512040','#b54750',10);
  glow(.74*W,621,.4*W,92,'#ff8650');
  // Пагода. Пять отдельных крыш с поднятыми карнизами, балконами и окнами.
  function pagoda(x,y,s){
    g.save();g.translate(x,y);g.scale(s,s);
    const dark='#271327',rim='#bd4c39';
    line(0,0,0,-353,3,dark);
    for(let i=0;i<10;i++)disk(0,-289-i*4,7-i*.47,1.35,dark);
    disk(0,-337,3,5,dark);
    for(let j=4;j>=0;j--){
      const w=96-j*9,Y=-55-j*48;
      const roof=j===4?54:31;
      g.fillStyle=dark;g.fillRect(-w*.54,Y,w*1.08,60);
      g.fillStyle='#622137';g.fillRect(-w*.52,Y+14,w*.45,30);
      for(let k=-4;k<=4;k++){
        const X=k*w*.11;
        g.fillStyle=rnd()>.26?'#ff8947':'#9d3e2e';
        g.fillRect(X-2.8,Y+19,4.2,12);
        g.fillStyle='#362037';g.fillRect(X-2.8,Y+24,4.2,1.7);
      }
      for(const d of [-1,1]){
        g.save();g.scale(d,1);
        g.beginPath();g.moveTo(-1,Y-roof-8);
        g.bezierCurveTo(w*.22,Y-roof+4,w*.61,Y+1,w*1.02,Y-16);
        g.quadraticCurveTo(w*.94,Y+2,w*.68,Y+6);
        g.lineTo(w*.56,Y+12);g.lineTo(-1,Y+12);g.fillStyle=dark;g.fill();
        line(w*.98,Y-14,w*1.08,Y-24,2.4,dark);
        line(w*.93,Y-5,0,Y+7,2,d?'#a44034':rim);
        for(let k=0;k<9;k++)line(w*(.11+k*.087),Y+9-k,w*(.12+k*.087),Y+14-k,2,dark);
        line(w*.86,Y-3,w*.86,Y+11,1,dark);
        disk(w*.86,Y+11,2.4,4,'#ffb752');
        g.restore();
      }
      g.fillStyle=dark;g.fillRect(-w*.69,Y+37,w*1.38,4);
      line(-w*.68,Y+29,w*.68,Y+29,1.7,dark);
      for(let k=-6;k<=6;k++)line(k*w*.112,Y+29,k*w*.112,Y+39,1.7,dark);
    }
    g.restore();
  }
  pagoda(.893*W,532,Math.min(.86,W*.00051));
  function pine(x,y,size,ink,lean=1){
    g.save();g.translate(x,y);g.scale(size*lean,size);
    g.strokeStyle=ink;g.lineWidth=.055;g.lineCap='round';
    g.beginPath();g.moveTo(0,0);g.bezierCurveTo(.031,-.34,-.13,-.51,.031,-.94);g.stroke();
    for(let j=0;j<8;j++){
      const s=(j%2?1:-1),l=(1-j/10)*(.19+rnd()*.23),h=-.29-j*.086;
      line(-.02,h,s*l,h-.13,.022,ink);
      for(let k=0;k<9;k++)disk(s*l+(rnd()-.5)*l,h-.14-rnd()*.08,l*(.28+rnd()*.24),.029+rnd()*.028,ink,-.13*s);
    }
    disk(.02,-.98,.14,.08,ink);
    g.restore();
  }
  const bank=u=>586+25*Math.sin(u*19)-92*Math.exp(-((u-.924)**2)/.006)-79*Math.exp(-((u-.032)**2)/.003);
  ridge(5,bank,'#2c142a','#52203a',16);
  for(let i=0;i<55;i++){
    const x=rnd()*W,y=bank(x/W)+noise(x,5)*24+8;
    if(Math.abs(x-W*.893)>51)pine(x,y,12+rnd()*42,'#32162c',rnd()>.5?1:-1);
  }
  pine(.963*W,506,150,'#211126',-1);pine(.813*W,560,71,'#38162c');
  for(let i=0;i<175;i++){
    const x=rnd()*W,y=bank(x/W)+noise(x,5)*24+15+rnd()*41;
    disk(x,y,1+rnd()*1.7,.7+rnd(),rnd()>.45?'#ffae5d':'#f05332');
  }
  glow(.234*W,624,262,46,'#ff7850');
  g.fillStyle=color([[0,'#f77a50'],[.5,'#4e1931'],[1,'#170e20']],635,H);
  g.fillRect(0,636,W,364);
  // Ворота на отмели.
  g.save();g.translate(.16*W,638);const scale=Math.min(1.05,W/1660);g.scale(scale,scale);
  for(const d of [-1,1]){
    g.save();g.scale(d,1);
    poly('#341124',68,0,53,-174,70,-175,86,0);
    poly('#d03629',69,0,55,-174,60,-174,74,0);
    poly('#170f21',65,0,62,-41,85,-41,90,0);
    line(54,-45,90,-45,3,'#451634');
    g.restore();
  }
  poly('#591127',-110,-126,110,-126,105,-115,-105,-115);
  poly('#971927',-113,-171,113,-171,99,-154,-99,-154);
  g.beginPath();g.moveTo(-138,-190);g.quadraticCurveTo(0,-161,138,-190);g.lineTo(120,-173);g.quadraticCurveTo(0,-155,-120,-173);g.fillStyle='#201025';g.fill();
  line(-110,-125,110,-125,2.2,'#ee592d');g.fillStyle='#301027';g.fillRect(-10,-164,20,45);
  line(-4,-153,-4,-133,2,'#ff7b32');
  g.beginPath();g.moveTo(-58,-111);g.quadraticCurveTo(0,-75,58,-111);g.strokeStyle='#331427';g.lineWidth=2;g.stroke();
  for(let k=-2;k<=2;k++)line(20*k,-94-2*k*k,20*k,-86-2*k*k,2.5,'#ffda88');
  g.restore();
  // Чернильные ветви и крона на ближнем плане.
  function branch(x,y,len,a,depth){
    const xx=x+Math.cos(a)*len,yy=y+Math.sin(a)*len;
    const w=depth**2*.63;
    line(x,y,xx,yy,Math.max(1,w),'#150e20');
    if(depth>0){
      branch(xx,yy,len*(.64+rnd()*.24),a+rnd()*.6-.22,depth-1);
      branch(x+(xx-x)*.78,y+(yy-y)*.78,len*(.5+rnd()*.27),a-(.29+rnd()*.66),depth-1);
    }
    if(depth<3)for(let i=0;i<(full?27:13);i++){
      const u=rnd()-.5,v=rnd()-.5;
      const ink=['#230e20','#3d0e25','#7e1429','#a51a25','#dd3429'][Math.floor(rnd()*4.99)];
      disk(xx+u*61,yy+v*38,4+rnd()*7,1+rnd()*2.5,ink,rnd()*PI);
    }
  }
  branch(W+28,203,122,-2.36,5);
  branch(-45,34,136,.045,5);
  branch(-35,80,87,.62,4);
  branch(W+63,373,80,-2.7,4);
  return scene;
}
