import {T,V,pi,sin,cos} from './atelier.js';

// Мензура 630 мм, 24 лада. Ноль — у основания грифа, X направлена
// вдоль струн к головке, плоскость струн лежит на высоте 49 мм.
export const bridge=-.094,nut=.536,height=.049;
export const fretX=i=>bridge+(nut-bridge)*2**(-i/12);
export const stringY=(n,x)=>(2.5-n)*(.0105-.0026*(x-bridge)/(nut-bridge));

function carve(points,depth,bevel=.004){
  const shape=new T.Shape();
  shape.moveTo(...points[0]);
  for(const p of points.slice(1)){
    if(p.length===2)shape.lineTo(...p);
    else if(p.length===4)shape.quadraticCurveTo(...p);
    else shape.bezierCurveTo(...p);
  }
  shape.closePath();
  return new T.ExtrudeGeometry(shape,{depth,bevelEnabled:bevel>0,bevelSegments:4,
    bevelThickness:bevel,bevelSize:bevel,curveSegments:14,steps:1});
}

const metalVertex=`
  attribute vec3 paint;attribute float shine;
  varying vec3 tint,N,P,local;varying float gloss;
  uniform float ring,time;
  void main(){
    vec3 p=position;
    if(shine>3.5&&p.x>-.094&&p.x<.536){
      p+=normal*clamp((length((modelViewMatrix*vec4(p,1.)).xyz)-.98)*.00032,0.,.00061);
      float a=3.141593*(p.x+.094)/.63;
      p.y+=ring*.0016*sin(a)*sin(time*65.+p.y*436.)*(.81+.19*cos(a*3.));
    }
    vec4 point=modelViewMatrix*vec4(p,1.);
    P=point.xyz;N=normalMatrix*normal;tint=paint;gloss=shine;local=p;
    gl_Position=projectionMatrix*point;
  }
`;
const metalFragment=`
  varying vec3 tint,N,P,local;varying float gloss;
  uniform vec3 lamp;uniform float heat,hit;
  void main(){
    vec3 n=normalize(N),e=normalize(-P);
    if(dot(n,e)<0.)n=-n;
    vec3 r=reflect(-e,n);
    float v=max(dot(e,n),0.);
    float edge=pow(1.-min(v,1.),3.);
    float warm=pow(max(0.,dot(n,normalize(vec3(.81,.57,-.58)))),2.);
    float panel=pow(max(0.,dot(r,normalize(vec3(-.72,.87,.16)))),12.);
    float strip=exp(-abs(r.x+.26*r.y-.28)*28.)*smoothstep(-.3,.12,r.y);
    float wall=smoothstep(.04,.77,r.y)*(.24+.76*smoothstep(-.38,.13,r.x));
    float bounce=smoothstep(.42,.94,abs(r.x));
    float stripe=exp(-19.*abs(r.x+.46*r.y-.62+.21*local.x));
    float glossMap=.42+.41*smoothstep(-.12,.13,local.y+.72*local.x);
    float key=clamp(dot(n,normalize(vec3(-.54,.73,.6))),0.,1.);
    vec3 cold=vec3(.39,.65,.94),gold=vec3(1.,.52,.23);
    vec3 spec=cold*(.36*panel+.083*wall+strip*.49)+gold*(warm*.32+bounce*.11+stripe*.45);
    spec*=glossMap;
    vec3 c=tint*(.27+.79*key+.14*wall)+spec*(.19+.78*clamp(abs(gloss),0.,1.));
    c+=mix(cold,gold,smoothstep(-.42,.27,n.x))*edge*.39;
    if(gloss<0.){
      c=tint*(.27+.9*key)+spec*.18+vec3(.012,.017,.024)*(.5+wall);
      c+=edge*mix(cold,gold,.42)*.12;
      // Переплетение углеволокна исчезает за пределами разрешения пикселя.
      vec2 uv=vec2(local.x+local.y,local.y-local.x)*495.;
      float far=1.-smoothstep(.23,1.1,length(fwidth(uv)));
      c+=vec3(.014,.019,.023)*far*(.47+.5*sin(uv.x*3.14)*sin(uv.y*3.14));
      float ripple=abs(local.y-.085*sin(local.x*16.)+.007);
      c+=lamp*.095*exp(-ripple*29.)*(.58+heat);
    }else if(gloss>3.5)c=vec3(.30,.34,.37)+spec+edge*.38+lamp*hit*.26;
    else if(gloss>1.4)c=mix(lamp,tint,.16)*(.62+heat*.66+hit*.34)+vec3(.12,.07,.042);
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }
`;

export function electric(studio,parent){
  const b=studio.build(parent),I=[1,1,1],dark=0x171d24,black=0x090d14;
  const gold=0xc99758,champagne=0xf5c38b,steel=0x889399,accent=0xe7be86;
  const outline=[
    [-.195,.044],[-.194,.118,-.142,.149,-.077,.135],
    [-.019,.123,.002,.081,.052,.101],[.108,.132,.149,.143,.189,.119],
    [.194,.114,.171,.105,.148,.098],[.095,.079,.065,.044,.094,.022],
    [.095,-.025],[.066,-.062,.087,-.080,.132,-.089],
    [.140,-.095,.094,-.119,.061,-.108],[.007,-.087,-.019,-.099,-.059,-.135],
    [-.138,-.188,-.207,-.129,-.195,.044]
  ];
  b.add(carve(outline,.037,.008),dark,[0,0,-.013],I,null,.86);
  b.add(carve(outline,.002,.0035),gold,[0,0,.024],I,null,.91);
  b.add(carve(outline,.002,.0017),black,[-.001,0,.030],I,null,-.39);
  // Срезы, световой кант и второй хромированный рог.
  b.add(carve([[-.183,-.006],[-.178,-.127,-.122,-.158,-.064,-.12],
    [-.009,-.083,.022,-.076,.065,-.093],[-.022,-.055,-.095,-.091,-.183,-.006]],.001,.0016),
    0x36393b,[0,0,.033],I,null,.97);
  b.curve(accent,[[-.183,.044,.033],[-.159,.103,.033],[-.117,.12,.033],[-.065,.104,.033],
    [-.013,.079,.033],[.043,.084,.033],[.102,.109,.033],[.168,.119,.033]],
    [.00025,.0022,.0023,.0017,.0012,.0012,.002,.0003],2,.0016,7,48);
  b.curve(gold,[[-.176,-.048,.036],[-.15,-.102,.036],[-.105,-.121,.036],[-.055,-.101,.036],
    [-.008,-.088,.036],[.049,-.096,.036]],.0013,.94,.0011,7,28);
  b.curve(accent,[[-.159,-.075,.036],[-.134,-.103,.036],[-.1,-.109,.036],[-.058,-.096,.036]],
    [.0003,.0015,.0013,.00025],2,.0009);
  // Гриф с окантовкой, уменьшение ширины к верхнему порожку.
  b.add(carve([[.05,-.032],[nut,-.023],[nut,.023],[.05,.032]],.022,.0038),0x241d1c,[0,0,.007],I,null,.57);
  b.add(carve([[.05,-.033],[nut,-.024],[nut,.024],[.05,.033]],.004,.00085),0x191920,[0,0,.033],I,null,.29);
  for(const s of [-1,1]){
    b.rod(gold,[.051,s*.0325,.035],[nut,s*.0237,.035],.0011,.82);
    b.rod(dark,[.058,s*.0326,.03],[nut,s*.024,.03],.0023,.41);
  }
  for(let i=0;i<=24;i++){
    const x=fretX(i),w=.0235+.009*(nut-x)/.486;
    if(!i)b.box(champagne,[x,0,.042],[.004,.049,.008],null,.84);
    else b.rod(steel,[x,-w,.039],[x,w,.039],.00114,.87);
    if([3,5,7,9,12,15,17,19,21,24].includes(i)){
      const cx=(fretX(i-1)+x)*.5;
      for(const y of i%12?[w*.48]:[-w*.49,w*.49]){
        b.box(champagne,[cx,y,.0385],[.005,.009,.001],[0,0,-.5],.83);
        b.box(accent,[cx,y,.0391],[.0014,.006,.0007],[0,0,-.5],2);
      }
    }
  }
  const head=[[.527,-.022],[.573,-.033],[.663,-.006],[.68,.014],[.67,.019],[.607,.022],[.555,.034],[.527,.023]];
  b.add(carve(head,.014,.0038),0x11151c,[0,0,.009],I,null,.85);
  b.curve(gold,[[.544,.029,.026],[.576,.028,.026],[.611,.02,.026],[.671,.015,.026]],.0017,.9);
  b.curve(accent,[[.622,-.009,.027],[.649,.002,.027],[.668,.01,.027]],[.0007,.002,.00045],2);
  for(const x of [-.060,.018]){
    b.box(gold,[x,0,.036],[.033,.077,.009],[0,0,x<0?-.093:.043],.85);
    for(const sign of [-1,1]){
      const hx=x+sign*.007;
      b.box(black,[hx,0,.042],[.013,.073,.006],null,.42);
      for(let j=0;j<6;j++)b.drum(steel,[hx,stringY(j,hx),.045],[.00245,.0011,.00245],[pi/2,0,0],.89);
    }
  }
  b.box(black,[bridge-.011,0,.037],[.035,.078,.009],null,.53);
  for(let j=0;j<6;j++){
    const y=stringY(j,bridge),end=stringY(j,nut),s=j<3?1:-1;
    const px=.552+Math.min(j,5-j)*.025,py=s*(.022-(px-.552)*.12);
    b.box(gold,[bridge-.011,y,.044],[.025,.008,.008],null,.88);
    b.drum(black,[bridge-.02,y,.048],[.0028,.001,.0028],[pi/2,0,0],.75);
    for(const [x,z,r,h,c] of [[px,.028,.006,.008,gold],[px,.035,.0026,.01,steel]])
      b.drum(c,[x,py,z],[r,h,r],[pi/2,0,0],.91);
    b.rod(steel,[px,py,.012],[px,py+s*.019,.012],.002,.91);
    b.box(champagne,[px,py+s*.021,.012],[.012,.007,.011],[0,.48,0],.96);
    b.curve(steel,[[bridge,y,height],[.02,stringY(j,.02),height],[nut,end,height]],.00067-.000048*j,4,.00064,5,26);
    b.rod(steel,[nut,end,height],[px,py,.037],.0006,.9);
  }
  for(let i=0;i<2;i++){
    const x=-.078+i*.038,y=-.072+i*.012;
    b.drum(black,[x,y,.04],[.012,.009,.012],[pi/2,0,0],.6);
    b.drum(gold,[x,y,.046],[.010,.007,.010],[pi/2,0,0],.89);
    b.box(black,[x+.003,y,.050],[.008,.0018,.001],null,.2);
  }
  // Значок орбиты, инкрустация на верхней деке.
  b.hoop(gold,[-.135,.045,.034],.019,.09,null,.96);
  b.curve(accent,Array.from({length:14},(_,i)=>{
    const a=pi*2*i/13;return [-.135+.029*cos(a),.045+.006*sin(a)+.012*cos(a),.035];
  }),.0011,2,.001,5,26);
  b.orb(champagne,[-.135,.045,.035],[.005,.005,.0025],null,.82);
  for(const [x,y] of [[-.195,.036],[.17,.113]])b.orb(gold,[x,y,.005],[.009,.006,.007],null,.85);
  const root=b.end(),mesh=root.children[0];
  const uniforms={lamp:{value:new T.Color(0xe4a957)},time:{value:0},ring:{value:0},heat:{value:0},hit:{value:0}};
  mesh.material=new T.ShaderMaterial({uniforms,vertexShader:metalVertex,fragmentShader:metalFragment,side:T.DoubleSide});
  root.name='Орбита · шесть струн';
  return {root,uniforms,update(t,motion,heat,color){
    uniforms.time.value=t;uniforms.heat.value=heat;uniforms.ring.value=motion.ring;
    uniforms.hit.value=motion.impact;uniforms.lamp.value.setRGB(color.x,color.y,color.z);
  },dispose(){root.removeFromParent();mesh.geometry.dispose();mesh.material.dispose()}};
}
