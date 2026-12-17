// «Смена 06». Ночной машинный зал с выходом к реке. Статическая архитектура
// собрана в один буфер. Рельсы, мостки и трубы не создают отдельных вызовов.
import {silhouette} from './stage-lod.js';
import {T,V,pi,sin,cos,texture} from './atelier.js';
const vertex=`
  attribute vec3 paint;attribute float shine;
  varying vec3 tint,N,P; varying float gloss;
  void main(){
    vec4 p=modelMatrix*vec4(position,1.);
    P=p.xyz;N=normal;tint=paint;gloss=shine;
    gl_Position=projectionMatrix*viewMatrix*p;
  }
`;
const fragment=`
  varying vec3 tint,N,P; varying float gloss;
  uniform float t,heat,kick,beat,boost;
  uniform sampler2D skin;
  float sq(float x){return x*x;}
  void main(){
    vec3 n=normalize(N);
    vec3 eye=cameraPosition-P;
    float dist=length(eye);
    vec3 e=eye/dist;
    if(dot(n,e)<0.)n=-n;
    vec3 r=reflect(-e,n);
    float side=sign(P.x);
    vec2 uv=vec2(P.x+P.z*.41,P.y+P.z*.8);
    vec3 map=texture2D(skin,uv*.57).rgb;
    float rim=pow(1.-clamp(dot(n,e),0.,1.),3.);
    vec3 cool=vec3(.32,.54,.79),fire=vec3(1.,.51,.21);
    float a=max(0.,dot(n,normalize(vec3(-.77,1.,-.66))));
    float b=max(0.,dot(n,normalize(vec3(.33,.041,1.))));
    float c=max(0.,dot(n,normalize(vec3(-side,.19,.52))));
    float hot=exp(-abs(P.y-1.42)*1.25)*exp(-abs(P.z+2.9)*.39);
    float over=pow(smoothstep(-.4,.74,n.y),4.);
    float d=clamp(1.02-abs(P.x)*.04,.22,1.);
    float window=pow(max(0.,dot(r,normalize(vec3(.55,.78,-.91)))),12.);
    float tube=exp(-abs(r.x+.56)*26.)*max(0.,r.y);
    float slip=.35+.7*map.g;
    vec3 key=cool*(.23+.6*a+.42*over)+fire*(.11*b+(1.3+.32*beat)*hot*c);
    vec3 col=tint*key*d*(.53+.67*map.r);
    col+=mix(cool,fire,hot)*slip*(.55*window+.32*tube+.11*rim)*clamp(gloss,.05,1.);
    col+=fire*(.23+.18*heat)*hot*hot*c*gloss*.21;
    // Профиль решётки верхнего света проходит по балкам и настилу.
    float gobo=abs(fract((P.z+.49*P.y-.42*P.x)*.71)-.5);
    float shaft=smoothstep(.28,.485,gobo);
    float pocket=.57+.43*shaft;
    col*=pocket*(.81+.19*smoothstep(.02,.77,P.y));
    col+=cool*exp(-abs(P.y-2.6)*1.6)*max(.0,n.y)*.055;
    float fog=1.-exp(-.019*max(0.,dist-1.));
    col=mix(col,vec3(.037,.067,.111)*(.39+.76*hot),fog);
    if(gloss>1.3){
      float bright=gloss<2.?.72+.11*kick:gloss<3.?1.28+.67*heat+.29*kick:.46+.14*sin(P.x*5.);
      col=tint*bright*(.88+.12*slip+.18*boost);
    }
    gl_FragColor=vec4(col,1.);
    #include <colorspace_fragment>
  }
`;

function grain(){
  let seed=5571;
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)|0;return seed/4294967296+.5};
  const n=256,buf=new Uint8Array(n*n*4);
  for(let j=0;j<n;j++){
    const streak=rand();
    for(let i=0;i<n;i++){
      const k=(i+n*j)*4;
      buf[k]=Math.round(255*(.57*rand()+.32*streak+.09));
      buf[k+1]=Math.round(255*rand());
      buf[k+2]=Math.round(255*(.27+.27*rand()+.12*sin(i*.27)*cos(j*.26)+.2*streak));
      buf[k+3]=255;
    }
  }
  const map=new T.DataTexture(buf,n,n);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.generateMipmaps=true;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipMapLinearFilter;
  map.needsUpdate=true;
  return map;
}

function view(){
  // Силуэты и редкие окна нарисованы один раз. Впереди — настоящий
  // стальной каркас, поэтому при проезде сохраняются глубина и параллакс.
  return texture(3072,1024,(ctx,w,h)=>{
    let seed=61728;
    const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)|0;return seed/4294967296+.5};
    const fill=(x,y,a,b,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,a,b)};
    const line=(x,y,x2,y2,c,r=1)=>{
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.strokeStyle=c;ctx.lineWidth=r;ctx.stroke();
    };
    const gradient=ctx.createLinearGradient(0,0,0,h);
    for(const [k,c] of [[0,'#050a14'],[.32,'#102132'],[.53,'#344861'],[.69,'#7b6359'],[.755,'#cf8153'],[.85,'#283344'],[1,'#0c1622']])gradient.addColorStop(k,c);
    fill(0,0,w,h,gradient);
    for(let j=0;j<320;j++){
      const x=rng()*w,y=rng()*h*.73;
      ctx.fillStyle='rgba(6,14,24,'+(.008+.036*rng())+')';
      ctx.beginPath();ctx.ellipse(x,y,24+rng()*134,1+rng()*12,-.082,0,pi*2);ctx.fill();
    }
    for(let i=0;i<400;i++)fill(rng()*w,100+rng()*456,1+rng(),1,'#aac1d56b');
    for(let k=0;k<4;k++){
      let i=0;
      const base=h*(.748+.045*k);
      const c=['#46505b','#273444','#142435','#0d1926'][k];
      while(i<w){
        const bw=11+rng()*35,top=base-(42+rng()**2*170+rng()**8*110);
        fill(i,top,bw,h,c);
        if(rng()<.75){
          fill(i+bw*.24,top-6,bw*.42,9,c);
          const height=22+rng()*58;
          if(rng()<.51){
            fill(i+bw*.38,top-height,2,height,c);fill(i+bw*.38,top-height,2,2,'#e88652');
          }
        }
        for(let y=top+4;y<base-4;y+=6+rng()*3)for(let x=i+2;x<i+bw-2;x+=4.5){
          if(rng()>.8)fill(x,y,1+rng()*2,rng()*1.75+.64,rng()<.34?'#f8b374aa':'#cad8e6ab');
        }
        if(rng()<.079){
          const y=top-53,arm=94+rng()*54;
          line(i,y,i,base,c,4);line(i-31,y,i+arm,y,c,4);line(i,y,i,y-25,c,2);
          line(i,y-24,i-27,y,c,2);line(i,y-24,i+arm*.71,y,c,2);
          line(i+arm*.81,y,i+arm*.81,y+50,c);fill(i+arm-2,y-2,3,3,'#ec7c42');
        }
        i+=bw+rng()*9;
      }
    }
  });
}
function hall(scene,studio,u){
  const b=studio.build(scene),navy=0x232e39,blue=0x384756,rail=0x545e62,voids=0x0b121a,steel=0x777b79;
  const amber=0xff9951,tungsten=0xffd49a,ice=0x9abbce,brass=0xc38346;
  const box=(c,x,y,z,w,h,d,r=0,a=.46)=>b.box(c,[x,y,z],[w,h,d],r?[0,0,r]:null,a);
  // Опоры секций, мостик на втором ярусе, ребристая обшивка,
  // индикаторы, рельс с приводом жалюзи и кабель-канал.
  for(const s of [-1,1]){
    for(let row=0;row<5;row++){
      const depth=-2.54-row*2.08;
      const x=s*(2.14+.24*row);
      const dx=x-s*.45;
      box(navy,x,1.46,depth,.43,3.54,.6,0,.54);
      for(const h of [.12,.76,2.28,2.56]){
        box(rail,x,h,depth,.638,.086,.74,0,.85);
        box(voids,x,h,depth+.382,.435,.047,.03);
        for(const j of [-1,1])box(steel,x+j*.26,h,depth+.383,.032,.035,.038,0,.96);
      }
      if(row<3){
        box(voids,x+s*.368,.925,depth+.26,.16,1.77,.27);
        for(let l=0;l<3;l++)b.rod(l===1?brass:rail,[x+s*(.317+.053*l),.23,depth+.411],[x+s*(.317+.053*l),1.69,depth+.411],.021,.76);
        for(let l=0;l<6;l++)box(blue,x+s*.363,.385+.197*l,depth+.396,.173,.038,.103);
      }
      for(const delta of [-.241,.241])box(blue,x+delta,1.46,depth,.085,3.74,.72,0,.92);
      box(voids,x,1.34,depth+.331,.32,2.4,.088);
      box(steel,x,1.383,depth+.38,.028,2.21,.048,0,.83);
      box(amber,x+s*.078,1.34,depth+.39,.022,1.86,.016,0,2.12);
      for(let k=0;k<9;k++){
        box(blue,x,.26+k*.269,depth+.352,.343,.066,.148,0,.8);
        box(voids,x-s*.23,.26+k*.269,depth+.36,.048,.077,.11);
      }
      box(blue,x*.79,3.25,depth,.29,1.68,.46,-s*.815,.75);
      box(rail,dx*.85,3.36,depth+.075,.054,1.59,.48,-s*.815,.82);
      box(navy,0,3.935,depth,Math.abs(x)*2,.36,.53);
      box(rail,0,3.734,depth,Math.abs(x)*2,.05,.59);
      box(ice,s*1.07,3.682,depth,.69,.038,.061,0,1.6);
      if(row<3){
        const px=x+s*.6;
        box(voids,px,1.05,depth+.06,.74,2.49,.4);
        for(let k=0;k<15;k++)box(rail,px, .19+k*.127,depth+.31,.68,.052,.085,0,.78);
        box(amber,px,2.01,depth+.332,.48,.042,.076,0,1.63);
      }
    }
    // Кромка портала и ряды низких сигнальных фонарей.
    for(let j=0;j<6;j++){
      const x=s*(1.71+j*.151);
      box(voids,x,.43,-1.59,.139,1.26,.54);
      box(blue,x,.48,-1.27,.13,.866,.068);
      box(brass,x,.449,-1.231,.018,.844,.017);
      const h=.035+.016*cos(j*1.61);
      box(j===0?tungsten:amber,x,.903,-1.217,.076,h,.036,0,1.7);
    }
    // Масштабные воздуховоды с фланцами, изоляция и кабельные связки.
    for(let k=0;k<4;k++){
      const x=s*(3.46+k*.193),h=.773+k*.26;
      b.rod(blue,[x,h,-12],[x,h,1.2],.109,.73);
      for(let j=0;j<6;j++)b.drum(rail,[x,h,-j*1.66],[.136,.064,.136],[pi*.5,0,0],.95);
    }
    for(let k=0;k<3;k++){
      const z=-3-k*.137;
      b.curve(voids,[[s*3.1,3.1,z],[s*1.85,2.51-.15*k,z],[s*1.24,2.48-.12*k,z],
        [s*.38,3.05,z],[s*.21,3.86,z]],.012+.009*k,.4,undefined,6,26);
    }
    for(let i=0;i<4;i++){
      const x=s*(2.34+.297*i),z=-2.4+i*.045;
      box(voids,x,.112,z,.282,.192,1.15);
      box(steel,x,.214,z,.277,.023,1.12,0,.79);
      for(let j=0;j<12;j++)box(navy,x,.227,z-.43+j*.078,.24,.011,.036);
      box(amber,x,.124,z+.58,.19,.027,.014,0,1.85);
    }
    for(let i=0;i<4;i++){
      const k=i*.035;
      b.curve(i===2?brass:voids,[[s*3.58,2.39+k,-1.62],[s*3.39,1.51+k,-1.54],[s*2.88,.86+k,-1.49],
        [s*2.58,.44+k,-1.23],[s*2.72,.079+k,-.74],[s*3.25,.04+k,.31]],.02,.52,.021,7,28);
    }
    // Вдоль заката — висячий технический мост, косынки и поручни.
    box(navy,3.55*s,1.74,-5.27,5.08,.24,.86);
    box(rail,3.55*s,1.86,-4.78,5.12,.042,.053);
    for(let j=0;j<9;j++){
      const x=s*(1.02+j*.585);
      box(rail,x,2.067,-4.79,.035,.43,.037);
      box(steel,x,1.54,-4.99,.049,.52,.057,-s*.74,.63);
      box(j%4?amber:ice,x,1.738,-4.813,.095,.044,.035,0,1.9);
    }
    box(rail,3.55*s,2.269,-4.79,5.1,.022,.035);
    box(rail,3.55*s,2.095,-4.79,5.1,.016,.026);
    box(blue,s*1.34,1.55,-4.04,.16,3.87,.32,-s*.284,.66);
    box(brass,s*1.247,1.566,-3.85,.038,3.83,.043,-s*.284,.83);
    box(tungsten,s*1.228,1.371,-3.813,.027,1.83,.031,-s*.284,2.35);
    // Низкие рампы, направленные поперёк пола.
    for(let i=0;i<4;i++){
      const x=s*(.73+i*.342);
      box(voids,x,.139,-1.969,.31,.248,.292);
      box(blue,x,.21,-1.808,.296,.091,.058);
      box(i<2?tungsten:amber,x,.207,-1.77,.228,.027,.014,0,2.38);
      for(let j=0;j<4;j++)box(rail,x,.046+j*.026,-1.816,.24,.008,.024);
      for(const a of [-1,1])box(steel,x+.136*a,.129,-1.817,.009,.194,.038,0,.93);
    }
    for(let i=0;i<11;i++){
      const z=-7.6+i*.89;
      box(blue,s*1.739,.027,z,.182,.059,.878);
      box(steel,s*1.65,.054,z,.016,.011,.819);
      box(i%3?amber:ice,s*1.738,.06,z,.018,.012,.27,0,1.78);
    }
    for(let k=0;k<3;k++){
      const x=s*(1.48+k*1.16);
      box(navy,x,1.4,-12,.34,4.4,.48);
      box(steel,x+s*.22,1.44,-11.73,.065,4.43,.34);
      box(ice,x,1.25,-11.72,.029,1.76,.04,0,1.5);
    }
  }
  for(const y of [.196,.441])box(rail,0,y,-4.82,4.76,.023,.027);
  for(let i=-4;i<=4;i++)box(steel,i*.518,.205,-4.82,.019,.48,.035);
  const mesh=b.end().children[0];
  const shader=new T.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,uniforms:u,side:T.DoubleSide});
  mesh.material=shader;
  return mesh;
}

const deckVertex=`
  varying vec3 P;
  uniform mat4 mirrorPose,shadowPose;
  varying vec4 reflection;
  varying vec3 shadow;
  void main(){
    vec4 pos=modelMatrix*vec4(position,1.);
    P=pos.xyz;
    reflection=mirrorPose*pos;
    shadow=(shadowPose*pos).xyz*.5+.5;
    gl_Position=projectionMatrix*viewMatrix*pos;
  }
`;
const deckFragment=`
  varying vec3 P,shadow;
  varying vec4 reflection;
  uniform sampler2D skin,mirror,shade;
  uniform float t,heat,kick,beat,detail;
  float track(float x,float width){
    float aa=max(.0004,.56*fwidth(x));return 1.-smoothstep(width-aa,width+aa,abs(x));
  }
  float occlusion(vec2 at){
    return 1.-step(shadow.z-.002,texture2D(shade,at).x);
  }
  float blob(vec2 s,vec2 c,vec2 shape){
    vec2 v=(s-c)/shape;return exp(-dot(v,v));
  }
  void main(){
    vec2 uv=P.xz;
    vec3 n=texture2D(skin,uv*.32).rgb;
    float m=texture2D(skin,uv*vec2(.65,4.7)).r;
    float grain=.53*n.r+.25*m+.21*n.b;
    vec3 e=normalize(cameraPosition-P);
    float fresnel=pow(1.-clamp(e.y,0.,1.),2.);
    vec2 tile=(uv+vec2(.31,.28))*vec2(1.63,1.98);
    vec2 grid=abs(fract(tile)-.5);
    float seam=max(track(grid.x-.494,.006),track(grid.y-.494,.007));
    float lip=max(track(grid.x-.474,.004),track(grid.y-.476,.004));
    float studs=track(length(grid-vec2(.424,.414)),.013);
    float dist=length(uv);
    float stamps=track(dist-1.42,.007)+track(dist-1.457,.0026);
    float path=abs(uv.x);
    float rail=track(path-1.33,.092);
    float tread=track(fract(uv.y*28.)-.5,.24)*rail;
    float band=track(path-1.18,.012);
    float marker=track(path-1.22,.025)*track(fract(uv.y*3.+uv.x*sign(uv.x)*4.)-.5,.23);
    vec3 cool=vec3(.24,.42,.68),warm=vec3(.98,.51,.21);
    float upper=blob(uv,vec2(-.45,-1.45),vec2(.71,2.4));
    float key=blob(uv,vec2(0.,-.23),vec2(.84,1.22));
    float slit=blob(uv,vec2(1.07,-1.09),vec2(.38,2.44));
    vec3 lamp=warm*(.73+.26*heat)*slit+cool*.67*upper+vec3(.77,.74,.66)*.46*key;
    float sh=0.;
    if(detail>0.5&&min(min(shadow.x,shadow.y),min(1.-shadow.x,1.-shadow.y))>.001){
      float a=detail>2.5?.0021:.0038;
      sh=.20*(occlusion(shadow.xy)+occlusion(shadow.xy+vec2(a,a))+occlusion(shadow.xy+vec2(-a,a))+
        occlusion(shadow.xy+vec2(a,-a))+occlusion(shadow.xy-vec2(a,a)));
    }
    float contact=blob(uv,vec2(-.156,.064),vec2(.095,.21))+blob(uv,vec2(.156,-.044),vec2(.095,.22));
    vec3 floorTint=vec3(.031,.041,.056)*(.39+.76*grain+.36*lip+.72*studs);
    floorTint*=1.-.84*seam-.36*tread;
    vec3 col=floorTint*(.59+lamp*3.1)+lamp*.14*(.26+grain);
    col+=mix(cool,warm,.59)*.091*stamps+warm*(.28*band+.17*marker);
    float gobo=abs(fract((uv.y-.42*uv.x)*.71)-.5);
    float slot=smoothstep(.21,.426,gobo);
    float lightwell=1.-smoothstep(.31,1.63,length(uv*vec2(.94,1.03)));
    float cover=mix(.22+.58*slot,.77+.23*slot,lightwell);
    col*=cover*(1.-sh*.78);
    col+=vec3(.12,.19,.25)*upper*pow(slot,3.)*grain*(1.-sh)*.44;
    if(detail>1.5){
      vec2 at=reflection.xy/reflection.w*.5+.5;
      vec2 distor=(n.gb-.5)*vec2(.004,.027);
      vec3 image=texture2D(mirror,at+distor).rgb;
      vec3 side=texture2D(mirror,at-distor+vec2(.002,-.004)).rgb;
      float puddle=smoothstep(.33,.86,grain);
      col+=mix(side,image,.58)*(.035+.23*fresnel+.072*puddle)*(1.-.62*sh)*(1.-.53*seam);
    }
    col*=1.-.88*min(1.,contact);
    col*=.9-.5*smoothstep(1.2,6.,dist);
    gl_FragColor=vec4(col,1.);
    #include <colorspace_fragment>
  }
`;

function shafts(scene,u){
  const pos=[],uv=[],colors=[],ix=[];
  function beam(x,y,z,dx,dz,reach,width,color){
    const c=new T.Color(color);
    for(let i=0;i<2;i++){
      const n=pos.length/3,tilt=i?.143:-.042;
      const w=width*(i?.54:1);
      const points=[[x-.055,y,z],[x+.055,y,z],[x+dx-w,reach,z+dz-tilt],[x+dx+w,reach,z+dz+tilt]];
      for(const p of points){pos.push(...p);colors.push(c.r,c.g,c.b)}
      uv.push(0,0,1,0,0,1,1,1);ix.push(n,n+2,n+1,n+1,n+2,n+3);
    }
  }
  beam(-1.6,3.54,-2.61,1.85,1.3,-.05,.82,0x849fc2);
  beam(1.45,3.41,-2.14,-1.82,1.5,-.05,.83,0xdda779);
  beam(2.07,2.87,-3.18,-.79,.32,-.05,.57,0xff8848);
  beam(-1.29,3.45,-2.54,.84,1.9,-.03,.39,0x7d9eca);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('tint',new T.Float32BufferAttribute(colors,3));g.setIndex(ix);
  const mat=new T.ShaderMaterial({depthWrite:false,transparent:true,side:T.DoubleSide,blending:T.AdditiveBlending,uniforms:u,
    vertexShader:`attribute vec3 tint;varying vec3 c;varying vec2 v;
      void main(){c=tint;v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 c;varying vec2 v;uniform float heat,beat,t;
      void main(){
        float x=(v.x-.5)*2.;
        float mask=pow(max(0.,1.-x*x),2.88);
        float b=.78+.12*sin(37.*x+t*.22)+.04*sin(69.*x);
        float light=mask*b*pow(max(0.,1.-v.y),.8)*(.061+.050*heat+.016*beat);
        gl_FragColor=vec4(c*light,1.);
        #include <colorspace_fragment>
      }`});
  const cone=new T.Mesh(g,mat);cone.renderOrder=2;
  scene.add(cone);return cone;
}

function atmosphere(scene,u){
  const g=new T.BufferGeometry(),pts=[];
  let s=5438;
  const r=()=>{s=(Math.imul(s,1664525)+1013904223)|0;return s/2147483648};
  for(let i=0;i<670;i++)pts.push(3.2*r(),1.72+1.6*r(),1.75*r()-1.36);
  g.setAttribute('position',new T.Float32BufferAttribute(pts,3));
  const mat=new T.ShaderMaterial({depthWrite:false,transparent:true,blending:T.AdditiveBlending,uniforms:u,
    vertexShader:`uniform float t,heat;varying float strength;void main(){
      vec3 p=position;
      p.x+=.12*sin(.41*t+p.z*8.);p.y+=.13*cos(.28*t+p.x*4.);
      vec4 q=modelViewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*q;
      gl_PointSize=clamp(3.5/max(.1,-q.z),.9,3.2);
      strength=.25*(.72+.38*heat)*(.5+.5*sin(p.z*34.+t*.73))*smoothstep(.59,1.4,-q.z);
    }`,
    fragmentShader:`varying float strength;void main(){
      vec2 u=gl_PointCoord-.5;
      gl_FragColor=vec4(vec3(.8,.71,.56)*strength*(1.-smoothstep(0.,.26,dot(u,u))),1.);
    }`});
  const fog=new T.Points(g,mat);scene.add(fog);return fog;
}

export function buildHangar(scene,studio,u){
  const skin=grain(),bg=view();
  const depth=new T.WebGLRenderTarget(384,384,{depthBuffer:true});
  depth.depthTexture=new T.DepthTexture(384,384,T.UnsignedIntType);
  const sun=new T.OrthographicCamera(-1.33,1.33,1.33,-1.33,.06,8);
  sun.position.set(-2.2,4.16,-1.82);sun.lookAt(0,.39,.04);sun.updateMatrixWorld(true);
  sun.layers.set(1);
  u.skin={value:skin};u.shade={value:depth.depthTexture};
  u.shadowPose={value:new T.Matrix4().multiplyMatrices(sun.projectionMatrix,sun.matrixWorldInverse)};
  u.mirrorPose={value:new T.Matrix4()};
  const wall=hall(scene,studio,u);
  const city=new T.Mesh(new T.PlaneGeometry(51,17),new T.MeshBasicMaterial({map:bg,color:0x9caec1}));
  city.position.set(0,4.5,-16.2);scene.add(city);
  const deck=new T.Mesh(new T.PlaneGeometry(36,36),new T.ShaderMaterial({uniforms:u,vertexShader:deckVertex,fragmentShader:deckFragment}));
  deck.rotation.x=-pi/2;deck.position.y=-.002;scene.add(deck);
  const cones=shafts(scene,u),dust=atmosphere(scene,u);
  const items=[wall,city,deck,cones,dust];
  const mark=texture(768,416,(g,w,h)=>{
    g.fillStyle='#13222d';g.fillRect(0,0,w,h);
    g.strokeStyle='#465460';g.lineWidth=7;g.strokeRect(16,16,w-32,h-32);
    g.fillStyle='#dea666';g.fillRect(41,42,19,h-84);
    g.fillStyle='#9fadb0';g.font='800 245px Arial';g.fillText('06',85,300);
    g.font='600 55px Segoe UI';g.fillText('AGATA',396,145);
    g.fillStyle='#d99554';g.font='500 37px Consolas';g.fillText('N O V A',398,211);
    g.fillStyle='#818e91';g.fillRect(396,249,302,4);
    for(let i=0;i<40;i++)g.fillRect(399+7*i,278,1+i%4,37);
  });
  const sign=new T.Mesh(new T.PlaneGeometry(.79,.43),new T.MeshBasicMaterial({map:mark,color:0x9eacb4}));
  sign.position.set(-2.75,1.446,-2.12);scene.add(sign);items.push(sign);
  // В карте теней нужна только глубина. Двойные кватернионы и изгиб
  // ушей вычисляет тот же вершинный шейдер, текстуры эмали не читаем.
  const casters=[];
  function prepare(object){
    if(!object.isMesh)return;
    const source=object.material;
    const shadow=source.isShaderMaterial?
      new T.ShaderMaterial({vertexShader:source.vertexShader,uniforms:source.uniforms,
        defines:source.defines,side:source.side,colorWrite:false,
        fragmentShader:'void main(){gl_FragColor=vec4(0.);}'}):
      new T.MeshDepthMaterial({side:source.side,colorWrite:false});
    object.layers.enable(1);
    const full=object.geometry;
    casters.push({object,source,shadow,full,lite:silhouette(full)});
  }
  let init=false;
  return {update(renderer,artist,q,reflect,reflection){
    dust.visible=q>0;cones.visible=true;
    if(artist.loaded&&!init){
      artist.root.traverse(prepare);
      init=true;
    }
    if(q>0&&init){
      const size=q===3?640:q===2?448:320;
      if(depth.width!==size)depth.setSize(size,size);
    }
    const previous=renderer.getRenderTarget();
    if(q<1||!init&&!reflect)return;
    try{
      for(const row of casters)row.object.geometry=row.lite;
      if(init){
        for(const row of casters)row.object.material=row.shadow;
        renderer.setRenderTarget(depth);renderer.render(scene,sun);
        for(const row of casters)row.object.material=row.source;
      }
      if(reflect){
        reflect.updateMatrixWorld(true);
        u.mirrorPose.value.multiplyMatrices(reflect.projectionMatrix,reflect.matrixWorldInverse);
        deck.visible=false;renderer.setRenderTarget(reflection);renderer.render(scene,reflect);
      }
    }finally{
      renderer.setRenderTarget(previous);deck.visible=true;
      for(const row of casters){row.object.geometry=row.full;row.object.material=row.source}
    }
  },dispose(){
    for(const obj of items){obj.removeFromParent();obj.geometry.dispose();obj.material.dispose()}
    for(const {shadow,lite,full} of casters){shadow.dispose();if(lite!==full)lite.dispose()}
    casters.length=0;bg.dispose();mark.dispose();skin.dispose();depth.dispose();
  }};
}
