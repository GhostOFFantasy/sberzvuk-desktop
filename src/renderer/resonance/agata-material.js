// Агата 06.5. Оригинальная эмаль, гравировка и световые дорожки.
export const vertexShader=`attribute vec4 jointIDs,weights;
uniform vec4 palette[118];
#ifdef ORIGINAL_SHAPE
attribute vec4 region,detail5,fibers;
attribute float comb;
varying vec4 engraving,strand8;
uniform vec2 ears;
#else
attribute float alloy;
#endif
varying vec3 coord,world,N;
varying vec2 tex;
varying vec4 tags;
varying float metal;
vec3 spin(vec4 q,vec3 p){return p+2.*cross(q.xyz,cross(q.xyz,p)+q.w*p);}
void main(){
  // Орнамент и глаза привязаны к исходной поверхности. Свет следует за позой.
  coord=position/32.;tex=uv;
  vec3 p=coord,n=normal;
  #ifdef ORIGINAL_SHAPE
  tags=region;metal=0.;engraving=vec4(detail5.xyz,comb/1800.);strand8=fibers;
  float s=sign(p.x);
  float a=region.x*s*(s>0.?ears.y:ears.x)*.69;
  vec2 base=vec2(48.*s,948.);
  mat2 turn=mat2(cos(a),sin(a),-sin(a),cos(a));
  p.xy=turn*(p.xy-base)+base;n.xy=turn*n.xy;
  #else
  tags=vec4(0.);metal=alloy;
  #endif
  // Двойные кватернионы сохраняют объём при развороте запястья.
  ivec4 j=ivec4(jointIDs)*2;
  vec4 q0=palette[j.x],q1=palette[j.y],q2=palette[j.z],q3=palette[j.w];
  vec4 w=weights*vec4(1.,dot(q1,q0)<0.?-1.:1.,dot(q2,q0)<0.?-1.:1.,dot(q3,q0)<0.?-1.:1.);
  vec4 q=mat4(q0,q1,q2,q3)*w;
  vec4 d=mat4(palette[j.x+1],palette[j.y+1],palette[j.z+1],palette[j.w+1])*w;
  float inv=inversesqrt(max(dot(q,q),1e-8));q*=inv;d*=inv;
  vec3 at=spin(q,p*.0015)+2.*(d.xyz*q.w-q.xyz*d.w+cross(q.xyz,d.xyz));
  N=spin(q,n);world=at/.0015;
  gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);
}`;
export const fragmentShader=`uniform float revision;
const float unifiedShell=1.,refined=1.,finish=1.;
#ifdef BODY6
uniform sampler2D tracing7;
#endif
varying vec3 coord,world,N;
varying vec2 tex;
varying vec4 tags;
varying float metal;
#ifdef ORIGINAL_SHAPE
varying vec4 engraving;
varying vec4 strand8;
#endif
uniform sampler2D inlayMap;
uniform float original, time, beat, motion, power, show, listening;
uniform vec2 openEye;
uniform vec4 expression;
uniform vec3 key, fill, rim, amber;
uniform float gain;
float sat(float f){return clamp(f,0.,1.);}
float sq(float v){return v*v;}
float grain(vec2 p){return fract(52.982067*fract(dot(p,vec2(.06711056,.00583715))));}
float lobe(vec3 r,vec3 a,float aspect,float width,float blur){
 vec3 dir=normalize(a),x=normalize(cross(dir,vec3(0.,1.,0.))),y=cross(x,dir);
 vec2 uv=abs(vec2(dot(r,x),dot(r,y)));
 float d=length(vec2(uv.x,uv.y*aspect));
 return (1.-smoothstep(width*.79,width+blur,d))*smoothstep(.16,.42,dot(r,dir));
}
vec3 lightBox(vec3 R,float r){
 float b=r*r*.72+.035;
 float travel=show*(.53*sin(time*.76)+beat*.3);
 vec3 left=normalize(vec3(-.84+travel,.52,.56));
 float strip=lobe(R,left,.38,.175,b)+.32*lobe(R,left+vec3(-.39,.02,-.64),.25,.04,b);
 float band=lobe(R,vec3(.87,.41-travel,.13),.26,.092,b)*.93;
 float soft=lobe(R,vec3(.67,.14,.94),.7,.45,b+.29);
 float top=lobe(R,vec3(.1,1.,-.34),1.85,.56,b+.06);
 float back=lobe(R,vec3(-.36+travel,.33,-.95),.32,.24,b+.02);
 float kick=lobe(R,vec3(.77,.03,-.83+travel),.42,.22,b);
 float under=lobe(R,vec3(-1.,-.53,.18),1.98,.16,b+.12);
 vec3 c=key*(strip*.58+top*.44+under*.19)+fill*(soft*.28+back*1.13)+rim*(kick*1.1+band*.78);
 return c*(1.10-.7*r)+mix(fill*.056,key*.17,sat(R.y+.32));
}
vec3 studioSoft(vec3 r,float gloss){
 vec3 l=normalize(vec3(-.72,.59,.63));
 float q=3.1+11.*gloss;
 float s1=pow(sat(dot(l,r)),q*1.52);
 float s2=pow(sat(dot(normalize(vec3(.82,.43,.28)),r)),q*2.);
 float crest=pow(sat(dot(normalize(vec3(.21,.89,-.42)),r)),q);
 float kick=pow(sat(dot(normalize(vec3(.66,.32,-.78)),r)),q);
 float haze=pow(sat(dot(normalize(vec3(-.55,.29,-.73)),r)),q);
 return (s1*.92+crest*.69)*key+(s2*.57+haze*.79)*fill+kick*rim*.83;
}
float goldFrom(vec3 s){return smoothstep(.036,.16,s.r-s.b)*smoothstep(.067,.26,s.r);}
void main(){
 vec3 n=normalize(N),V=normalize(cameraPosition-world*.0015);
 float x=abs(coord.x),h=coord.y,z=coord.z;
 float activeLine=0.,premium=0.,coatGold=0.,border=0.,facet=0.,seamLine=0.,tone=.5,engraved=0.,bodyAO=1.,textureNoise=0.;
 vec3 tint;float rough,gold,lens,ear,wire;
 #ifdef PART
 gold=metal;rough=mix(.29,.215,gold);tint=mix(vec3(.105,.103,.119),vec3(.63,.39,.19),gold);
 lens=0.;ear=0.;wire=0.;
 #else

 #ifdef ORIGINAL_SHAPE
 float ridgeLight=engraving.x,bronzeTint=engraving.y,angle=engraving.z,stroke=engraving.w;
 float cap=0.;
 #ifdef PLAIT
 cap=1.-smoothstep(657.3,658.9,h);
 #endif
 float rawWidth=max(fwidth(stroke),.0001);
 vec3 pattern=sin(stroke*vec3(25.,47.,79.))*(1.-smoothstep(vec3(.82),vec3(3.13),rawWidth*vec3(25.,47.,79.)));
 float brush=dot(pattern,vec3(.029,.021,.015));
 float ribs=sin(angle*409.)*(1.-smoothstep(.97,3.2,fwidth(angle)*409.));
 float edgeWidth=clamp(fwidth(bronzeTint)*.52,.009,.08);
 float lip=1.-smoothstep(.027-edgeWidth,.027+edgeWidth,abs(bronzeTint-.17));
 float insideEar=smoothstep(.327-edgeWidth,.327+edgeWidth,bronzeTint);
 // Constant-width double bead follows a smoothed distance on each pinna.
 float bandWidth=clamp(.65*fwidth(bronzeTint),.004,.052);
 lip=1.-smoothstep(.032-bandWidth,.032+bandWidth,abs(bronzeTint-.17));
 insideEar=smoothstep(.327-bandWidth,.327+bandWidth,bronzeTint);
 ribs*=.4*insideEar;
 float earLine=lip+insideEar;
 float tipWidth=clamp(fwidth(h)*.51,.115,.9);
 float tipD=max(min(h-633.9,649.8-h),max(1.11-abs(h-652.64),.91-abs(h-655.94)));
 float leafTip=smoothstep(-tipWidth,tipWidth,tipD);
 ear=tags.x;lens=tags.z;wire=tags.y*(1.-cap);
 gold=max(ear*earLine,cap*leafTip);
 rough=mix(.295,.4-.176*ridgeLight,wire);
 rough=mix(rough,.165,lens);
 rough=mix(rough,.246,gold);
 tint=vec3(.073,.081,.099);
 vec3 steel=mix(vec3(.035,.041,.054),vec3(.352,.339,.346),smoothstep(.27,.94,ridgeLight))*(1.+brush);
 tint=mix(tint,steel,wire);
 tint=mix(tint,vec3(.023,.026,.037),max(lens,cap));
 vec3 polished=mix(vec3(.756,.474,.211),vec3(.918,.68,.362),max(lip,1.-smoothstep(.01,.187,abs(bronzeTint-.385))));
 polished*=mix(.65+.392*ridgeLight+.033*ribs,1.,cap);
 tint=mix(tint,polished,gold);
 vec3 chart=texture2D(inlayMap,tex).rgb;
 #ifdef BODY6
 float center6=-.34-1.09*smoothstep(610.,750.,h);
 float u6=abs(coord.x-center6*(1.-smoothstep(42.,87.,x)));
 // Use a continuous panel response locally to keep old occlusion out of the polished join.
 float join8=(1.-smoothstep(9.,28.,x))*smoothstep(476.,505.,h)*(1.-smoothstep(540.,565.,h))*smoothstep(-53.,-34.,z);
 join8=max(join8,(1.-smoothstep(5.,19.,x))*smoothstep(22.,44.,-z)*smoothstep(506.,536.,h)*(1.-smoothstep(591.,614.,h)));
 chart.b=mix(chart.b,.416,join8*refined*.78);
 {
   float base7=center6+.53*smoothstep(785.,837.,h);
   float abscissa=abs(coord.x-base7*(1.-smoothstep(42.,87.,x)));
   float drape=smoothstep(21.,48.,abscissa)*(1.-smoothstep(66.,87.,abscissa))*smoothstep(695.,728.,h)*(1.-smoothstep(751.,778.,h));
   drape=smoothstep(21.,48.,abscissa)*(1.-smoothstep(66.,87.,abscissa))*smoothstep(699.,735.,h)*(1.-smoothstep(749.,780.,h));
   abscissa+=drape*11.*tanh((41.-z)*.048)*smoothstep(-4.,11.,z);
   vec2 atlas7=vec2(abscissa/560.,h/896.);
   // The centre fold cannot sample the other half of the distance atlas.
   vec2 lookup10=vec2(max(.5/2560.,atlas7.x)+.5*step(4.,-z),atlas7.y);
   vec3 stroke7=textureGrad(tracing7,lookup10,dFdx(atlas7),dFdy(atlas7)).rgb;
   stroke7.r-=.445*.23*smoothstep(64.,85.,abscissa)*(1.-smoothstep(20.,48.,abs(z)))*smoothstep(485.,535.,h)*(1.-smoothstep(552.,595.,h));
   if(h>813. && abscissa<41.){
     float top7=842.+4.*smoothstep(-8.,12.,-z);
     float radial7=34.+6.*(1.-smoothstep(813.,826.,h))-length(vec2(abscissa,-z-1.6));
     float keep7=min(top7-h,radial7);
     float aurum=max(min((stroke7.r-.5)/.445,keep7),min(.73-abs(h-top7),radial7));
     float cut7=max(min((stroke7.g-.5)/.54,keep7),min(.31-abs(h-top7+2.42),radial7));
     stroke7.rg=clamp(vec2(.5)+vec2(.445,.54)*vec2(aurum,cut7),0.,1.);
   }
   // Screen resolution independent rail and bearing masks. Guard the bearings from the pulse.
   chart.rg=stroke7.rg;
   activeLine=revision*smoothstep(.12,.92,stroke7.b);
   if(h<22.){
     float hem=7.6+smoothstep(-32.,50.,-z)*2.;
     float d10=h-hem;
     chart.r=clamp(.5+.445*max(min((chart.r-.5)/.445,d10),.6-abs(d10)),0.,1.);
     chart.g=clamp(.5+.54*max(min((chart.g-.5)/.54,d10),1.15-abs(d10+1.6)),0.,1.);
     activeLine*=smoothstep(1.,4.2,d10);
   }
   // Ease the response of the lacquer over repaired dents; do not retain their old occlusion map.
   float shoulder10=smoothstep(776.,793.,h)*(1.-smoothstep(812.,829.,h))*(1.-smoothstep(83.,105.,x));
   chart.b=mix(chart.b,.635,shoulder10);
   float dark10=smoothstep(730.,750.,h)*(1.-smoothstep(761.,790.,h))*smoothstep(55.,73.,x)*(1.-smoothstep(107.,120.,x));
   chart.b=mix(chart.b,.46,dark10*.57);
   chart.b=mix(chart.b,.47,.68*(1.-smoothstep(7.,23.,abs(h-101.7))));
   float panel11=smoothstep(557.,606.,h)*(1.-smoothstep(690.,720.,h))*smoothstep(12.,34.,z)*(1.-smoothstep(38.,59.,x));
   chart.b=mix(chart.b,.611+.035*smoothstep(10.,45.,x),panel11);
   chart.b=mix(chart.b,.572,smoothstep(795.,821.,h)*(1.-smoothstep(28.,53.,x)));
 }

 #endif
 float body=1.-tags.w;
 #endif
 float goldDist=(chart.r-.5)/.445;
 float g=(chart.g-.5)/.54;
 float width=max(.036,length(vec2(length(dFdx(coord)),length(dFdy(coord))))*.38);
 float soft=clamp(width,.035,.78);
 float resolved=1.-smoothstep(.21,.98,width);
 float lowCoverage=smoothstep(.04,.77,chart.r);
 float au=mix(lowCoverage,smoothstep(-soft,soft,goldDist),resolved);
 float seam=mix(smoothstep(.14,.81,chart.g),smoothstep(-soft,soft,g),resolved);
 float wMetal=clamp(.60*fwidth(goldDist)+.008,.036,.74);
 float wCut=clamp(.62*fwidth(g)+.016,.047,.67);
 au=mix(lowCoverage,smoothstep(-wMetal,wMetal,goldDist),resolved);
 seam=mix(smoothstep(.14,.81,chart.g),smoothstep(-wCut,wCut,g),resolved);
 // Compare in place against 06.4. Tone and specular response share a single
 // sampled breastplate reference on the neck, shoulder caps and upper back.
 // Blend below the shoulder girdle, before the secondary arm/waist panels.
 float shell12=0.;
 float lateral12=smoothstep(57.,92.,x);
 shell12=unifiedShell*smoothstep(687.-29.*lateral12,723.-33.*lateral12,h);
 float occlusion=1.-smoothstep(.0,.48,chart.b);
 float rimShadow=smoothstep(-.59-soft,-.40+soft,goldDist)*(1.-au);
 float ridge=smoothstep(-.08-soft,.24+soft,goldDist);
 float valley=smoothstep(-.56-soft,-.22+soft,goldDist)-ridge;
 premium=finish*body;
 tone=mix(chart.b,109./255.,shell12);
 float satin=smoothstep(.39,.73,tone);
 float grainSize=max(length(dFdx(tex)),length(dFdy(tex)));
 textureNoise=(grain(floor(tex*14700.))-.5)*(1.-smoothstep(.55,1.94,grainSize*14700.));
 float brushedMetal=sin(h*30.+x*.61+z*.91)*(1.-smoothstep(.02,.083,width));
 float polish=mix(.206,.44,satin);
 float seamDark=max(rimShadow,seam*(1.-au));
 vec3 base=mix(vec3(.038,.042,.054),vec3(.127,.14,.164),satin);
 base+=textureNoise*(.022+.02*satin);
 base*=.88+.20*smoothstep(.2,.8,tone);
 vec3 leaf=mix(vec3(.53,.288,.114),vec3(.815,.588,.325),ridge);
 leaf+=vec3(.03,.022,.015)*brushedMetal+textureNoise*.018;
 vec3 painted=mix(base*(1.-.84*seamDark),leaf,au);
 tint=mix(tint,painted,premium);
 rough=mix(rough,mix(polish+.13*seamDark,.237+.011*brushedMetal,au),premium);
 gold=mix(gold,au,premium);
 coatGold=au;seamLine=seamDark;// Keep the source occlusion on gold. Suppress the old UV patch boundary
 // on graphite and retain soft contact shadow in the actual recesses.
 float recess12=1.-smoothstep(.085,.35,chart.b);
 float shade12=1.-.6*(1.-smoothstep(0.,.48,109./255.));
 bodyAO=mix(1.-.6*occlusion,shade12*(1.-.49*recess12),shell12*(1.-au));
 facet=(1.-smoothstep(.035,.39,abs(goldDist-.11)))*resolved;
 engraved=valley;
 // Differential relief, expressed in world units on the surface, even across a UV seam.
 vec3 da=dFdx(world),db=dFdy(world);
 vec3 sn=normalize(N);
 vec3 ca=cross(db,sn),cb=cross(sn,da);
 float det=dot(da,ca);
 float height=.098*ridge-.047*valley-.058*seam*(1.-au);
 vec3 tilt=(ca*dFdx(height)+cb*dFdy(height))*sign(det)/max(1.e-6,abs(det));
 // Differentiate the distance, not discontinuous threshold coverage over a fragment quad.
 float faceSlope=.359*exp(-sq((goldDist-.084)/.183))-.126*exp(-sq((goldDist+.384)/.151));
 float jointSlope=-.089*exp(-sq((g+.021)/.218))*(1.-au);
 vec2 grad10=faceSlope*vec2(dFdx(goldDist),dFdy(goldDist))+jointSlope*vec2(dFdx(g),dFdy(g));
 tilt=(ca*grad10.x+cb*grad10.y)*sign(det)/max(1.e-6,abs(det));
 tilt/=max(1.,length(tilt)*2.6);
 vec3 sculpt=normalize(sn-tilt*resolved*.83);
 n=normalize(mix(n,sculpt,premium));
 #endif
 float nv=sat(dot(n,V));
 float fr=pow(1.-nv,3.8);
 vec3 R=reflect(-V,n);
 float a=sat(dot(n,normalize(vec3(-.62,.81,.56)))),b=sat(dot(n,normalize(vec3(.93,.26,.4))));
 vec3 direct=vec3(.36)+.57*key*a+.24*fill*b+.085*fill*sat(n.y+.65);
 vec3 reflected=lightBox(R,rough);
 vec3 spec=mix(vec3(.255),vec3(.54,.42,.245),gold);
 spec=mix(spec,vec3(.27,.29,.315),lens);
 spec+=.44*fr;
 float outline=pow(1.-nv,2.4);
 vec3 edge=mix(fill,rim,smoothstep(-.4,.4,n.x))*outline*(.28+show*.15);
 vec3 col=(direct*tint+reflected*spec+edge)*gain;
 #ifndef PART
 #ifdef ORIGINAL_SHAPE
 vec3 studioR=mat3(viewMatrix)*R;
 vec3 studioN=mat3(viewMatrix)*n;
 vec3 silkbox=studioSoft(studioR,.66);
 float edgeLight=pow(1.-nv,2.1);
 float cardA=dot(studioR,normalize(vec3(-.72,.28,.84)));
 float cardB=dot(studioR,normalize(vec3(.83,.02,.56)));
 float silverA=pow(max(0.,cardA),17.);
 float silverB=pow(max(0.,cardB),27.);
 float backCard=pow(max(0.,dot(studioR,normalize(vec3(.5,.58,-.8)))),9.);
 vec3 satinRoom=.095*reflected+.226*studioSoft(R,.68)+.453*silkbox+
 (silverA*.72+.16*backCard)*key+silverB*.54*fill+.066*fill;
 vec3 bounce=(.061+.22*edgeLight)*fill+(.033+.097*sat(studioN.y))*key;
 
 vec3 carbon=tint*(direct*.88+bounce)+satinRoom*(.243+.102*ridgeLight+.18*fr+brush*.38)+.42*edge;
 carbon*=.52+.71*ridgeLight;
 // Rolled strip lights around the lens and a tighter lobe on the convex edges of the original strands.
 vec3 glintDir=normalize(vec3(-.84,.51,.63));
 float nSilver=pow(sat(dot(studioR,glintDir)),21.);
 float highSilver=pow(sat(dot(studioR,normalize(vec3(.48,.78,.42)))),24.);
 float sharpKey=pow(sat(dot(studioR,normalize(vec3(-.9,-.08,-.43)))),24.);
 float sharpRim=pow(sat(dot(studioR,normalize(vec3(.79,.07,-.66)))),27.);
 vec3 silver=key*(nSilver*.24+.205*sharpKey)+fill*(highSilver*.18+.21*sharpRim);
 carbon+=(silver+.047*studioSoft(studioR,.74)+.031*key)*(.38+ridgeLight)*(.81+.19*ridgeLight);
 carbon-=max(carbon-.82,0.)*.65;
 if(refined>.5){
   // Directional satin with a short, feathered penumbra on either side of each hollow.
   // The comb follows the strand on the surface, even during plait swing.
   float phase8=atan(max(.00001,strand8.y),strand8.x);
   float footprint=fwidth(phase8);
   vec3 harmonics=vec3(5.,8.,13.);
   vec3 threads=cos(harmonics*phase8)*(1.-smoothstep(vec3(.78),vec3(2.94),harmonics*footprint));
   float weft=strand8.z*dot(threads,vec3(.52,.46,.31))+.22*strand8.w;
   float level8=clamp(ridgeLight,0.,1.);
   float roll8=mix(level8,smoothstep(.015,.98,level8),.37);
   vec3 base8=mix(vec3(.113,.121,.149),vec3(.331,.323,.334),roll8);
   vec3 light8=mix(satinRoom,studioSoft(studioR,.74),.16);
   vec3 key8=key*(.16+.42*a)+fill*(.09+.27*b)+.14;
   vec3 satin8=base8*key8+(.091+.255*roll8+.055*fr)*light8;
   satin8+=silver*(.15+.76*roll8)+edge*(.23+.32*roll8);
   satin8+=vec3(.018,.021,.027)+(.032*key+.02*fill)*level8;
   // A narrow return from the rim softbox follows the crown, tapering before the braid.
   float crown8=smoothstep(852.,904.,h);
   float combLight=pow(sat(dot(studioR,normalize(vec3(.57,.52,.73)))),8.);
   satin8+=(.036*fill+.066*mix(key,fill,.4)*combLight)*crown8*roll8*roll8;
   satin8*=1.+weft*(.054+.068*roll8);
   carbon=satin8-.63*max(vec3(0.),satin8-.82);
 }
 vec3 alloyLight=vec3(.356,.344,.319)+key*(.44*a+.06)+.193*b*fill;
 vec3 brass=tint*alloyLight+mix(reflected,satinRoom,.65)*vec3(.675,.535,.355)+.28*edge;
 brass+=.075*vec3(1.,.77,.5);
 brass*=mix(.79+.355*ridgeLight+.039*ribs,1.,cap);
 brass-=max(brass-.81,0.)*.29;
 col=mix(col,carbon*gain,wire);
 col=mix(col,brass*gain,gold);
 vec3 glass=vec3(.015,.017,.025)*direct+(.58*reflected+.42*satinRoom)*(.184+.31*fr)+.47*edge;
 col=mix(col,glass*gain,lens);
 // The signed arc is in object space and independent of both UV packing and camera angle.
 float junction=smoothstep(869.,884.,h)*(1.-smoothstep(948.,956.,h))*smoothstep(17.,29.,z);
 float coat9=smoothstep(-10.8,-2.25,stroke)*(1.-smoothstep(3.,7.,stroke))*junction;
 float bevel9=exp(-sq((stroke+.18)*1.13));
 vec3 soft9=vec3(.015,.017,.025)*direct+(.31*studioSoft(R,.65)+.39*silkbox+.21*satinRoom)*(.165+.20*fr)+.22*edge;
 vec3 rubber9=vec3(.025,.029,.041)+.039*silkbox+.042*edge+(.019*fill+.006*key)*bevel9;
 vec3 edge9=mix(soft9,rubber9,smoothstep(-2.2,-.12,stroke));
 edge9=mix(edge9,carbon,smoothstep(.43,2.52,stroke));
 col=mix(col,edge9*gain,coat9);
 float collar7=smoothstep(842.,856.,h)*(1.-smoothstep(860.,875.,h))*(1.-smoothstep(25.,37.,length(vec2(coord.x+.9,z+1.6))))*(1.-wire)*(1.-ear)*(1.-lens);
 col=mix(col,(vec3(.055,.065,.09)+.055*silkbox+.075*edge)*gain,collar7*.82);
 float throat9=smoothstep(841.,850.,h)*(1.-smoothstep(866.,880.,h))*(1.-smoothstep(25.,34.,length(vec2(coord.x+.9,z+5.))))*(1.-wire)*(1.-lens);
 col=mix(col,(vec3(.048,.053,.064)*direct+.108*satinRoom+.094*edge)*gain,throat9);
 #endif
 // Separate conductor and lacquer shader responses. The dark keyline survives a direct reflection.
 float sheen=smoothstep(.41,.69,tone);
 vec3 silk=studioSoft(R,1.-sheen);
 #ifdef ORIGINAL_SHAPE
 silk=mix(silk,satinRoom,.42);
 #endif
 vec3 reflection=mix(reflected,silk,.81)*(.30-.157*sheen+fr*.48);
 vec3 graphite=tint*direct+reflection*(1.-.85*seamLine)+edge*.83;
 #ifdef BODY6
 // Wide overhead strip and its weaker return. Both follow the local surface normal.
 float fabric=smoothstep(535.,612.,h)*(1.-smoothstep(696.,775.,h))*(1.-smoothstep(29.,75.,u6))*smoothstep(7.,35.,z);
 vec3 card6=mix(R,studioR,.58);
 float overhead=exp(-6.3*sq(card6.y-.51)-1.3*sq(card6.x+.16))*smoothstep(.2,.8,card6.z);
 float returned=exp(-9.2*sq(card6.y+.38)-1.96*sq(card6.x-.055))*smoothstep(.14,.72,card6.z);
 float fresco=smoothstep(.15,.83,studioN.z);
 graphite+=fabric*(1.-.92*seamLine)*fresco*(mix(key,fill,.67)*(.041+.138*overhead)+mix(key,fill,.4)*(.194*returned));
 #endif
 vec3 illumination=vec3(.356,.344,.319)+key*(.44*a+.06)+.193*b*fill;
 vec3 conductor=tint*illumination+mix(reflected,silk,.48)*vec3(.69,.544,.36)+vec3(.17,.145,.116)*facet;
 conductor+=.085*vec3(1.,.77,.5)+.28*edge;
 conductor-=max(conductor-.82,0.)*.32;
 #ifdef BODY6
 if(revision>.5){
   float aperture=smoothstep(.025,.75,max(openEye.x,openEye.y));
   float drive=activeLine*power*(.35+.65*aperture)*(1.+.45*beat);
   float lamp7=1.-exp(-drive*2.15);
   float core7=smoothstep(.01,.56,goldDist);
   vec3 hot=mix(amber,vec3(1.),.245*core7+.026);
   vec3 channel=hot*(.74+.43*core7+.26*max(0.,drive-1.))+.13*mix(reflected,silk,.48)+.09*facet;
   conductor=mix(conductor,channel,lamp7);
   graphite+=amber*(.242*exp(min(goldDist,0.)*1.82)+.046*exp(min(goldDist,0.)*.63))*smoothstep(-1.12,-.33,goldDist)*min(1.6,drive);
 }
 #endif
 vec3 seam10=(vec3(.024,.026,.034)+.027*silk+.051*edge)*(.85+.15*a);
 graphite=mix(graphite,seam10,.96*seam*(1.-au));
 vec3 finished=mix(graphite,conductor,coatGold);
 finished*=mix(bodyAO,1.,min(1.,activeLine*power)*coatGold*.93)*gain;
 col=mix(col,finished,premium);
 // Two separately driven tapered filaments, following the original visor surface.
 float side=step(0.,coord.x);
 float activeEye=mix(openEye.x,openEye.y,side);
 float len=expression.w;
 #ifdef ORIGINAL_SHAPE
 float uSpan=mix(26.,30.,side)*len;
 float t=(x-mix(26.,22.,side))/uSpan+.5;
 float u=sat(t),w=u*2.-1.;
 float leftEye=898.512+w*(3.7736+w*(-.0821+w*(8.7528+w*(2.1618-1.4715*w))));
 float rightEye=899.0498+w*(4.3404+w*(-.7357+w*(8.8109+w*(1.8294-2.1359*w))));
 float line=mix(leftEye,rightEye,side)+(expression.x-9.)*(u-.5)+(expression.y+.15)*4.*u*(1.-u)+expression.z;
 #endif
 float distanceY=abs(h-line);
 float ends=abs(t-u)*30.;
 float d=length(vec2(distanceY,ends));
 float taper=pow(max(0.,sin(u*3.141593)),.78);
 float radius=taper*activeEye*(1.14+.43*u+.16*beat);
 #ifdef ORIGINAL_SHAPE
 radius*=1.15;
 #endif
 float aa=clamp(.52*fwidth(h-line),.055,1.);
 float bulb=1.-smoothstep(radius-aa,radius+aa,d);
 float shine=(.65*exp(-d*.49)+.26*exp(-d*.178))*(.36+taper*.68);
 float visible=smoothstep(.01,.27,activeEye)*lens;
 #ifdef ORIGINAL_SHAPE
 shine=shine*1.06+.111*exp(-d*.126)*taper;
 #endif
 float brightness=visible*power;
 if(revision>.5)brightness*=1.+.25*beat;
 col+=brightness*(shine*amber*(1.29+beat*.4)+bulb*mix(amber,vec3(1.,.94,.76),.73));
 col=mix(col,mix(vec3(1.,.97,.83),mix(amber,vec3(1.),.5),revision*.65),sat(bulb*brightness*.88));
 // Warm acoustic baffles set inside the original ear rim.
 float inside=ear*smoothstep(-28.,-9.,z)*smoothstep(.04,.69,gold);
 #ifdef ORIGINAL_SHAPE
 inside*=.24+.12*motion+.64*listening;
 #endif
 vec2 q=vec2(x-43.,h-947.);
 float phase=length(q)*.93-time*3.6;
 float waves=pow(sat(.5+.5*cos(phase)),5.);
 float core=exp(-length(q-vec2(10.,12.))*.063);
 col+=inside*power*mix(amber,vec3(1.,.51,.128),revision)*(core*(.58+beat*1.75)+waves*(.06*motion+listening*(.23+beat*.6))+.052);
 #endif
 col+=vec3(grain(gl_FragCoord.xy)-.5)*.004;
 // 06.5 outputs display values. The concert lens and reflection buffers are linear.
 vec3 linearColor=mix(col/12.92,pow(max(vec3(0.),(col+.055)/1.055),vec3(2.4)),step(vec3(.04045),col));
 gl_FragColor=vec4(max(linearColor,0.),1.);
 #include <colorspace_fragment>
}`;
