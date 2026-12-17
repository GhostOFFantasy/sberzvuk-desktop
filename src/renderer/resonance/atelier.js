import * as T from '../vendor/three.module.min.js';

export const pi=Math.PI, sin=Math.sin,cos=Math.cos,sat=x=>Math.max(0,Math.min(1,x));
export const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
export function group(parent,x=0,y=0,z=0){
  const root=new T.Group();parent.add(root);root.position.set(x,y,z);return root;
}
export function texture(w,h,fn){
  const el=document.createElement('canvas');el.width=w;el.height=h;
  fn(el.getContext('2d'),w,h);
  const map=new T.CanvasTexture(el);map.colorSpace=T.SRGBColorSpace;return map;
}
function geometry(pos,ind){
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setIndex(ind);g.computeVertexNormals();return g;
}

// Профили вдоль сплайна. Для прядей и складок ширина и толщина разные.
function sweep(points,width,thick,segments,steps){
  const path=new T.CatmullRomCurve3(points.map(p=>V(...p)));
  const pts=path.getPoints(steps),vertices=[],ix=[];
  const radius=(a,k)=>{if(typeof a==='number')return a;const j=k/steps*(a.length-1),f=j%1;return a[Math.floor(j)]*(1-f)+a[Math.ceil(j)]*f};
  let last;
  for(let k=0;k<=steps;k++){
    const p=pts[k],t=pts[Math.min(k+1,steps)].clone().sub(pts[Math.max(k-1,0)]).normalize();
    const x=last?last.clone().addScaledVector(t,-last.dot(t)).normalize():t.clone().cross(Math.abs(t.z)<.98?V(0,0,1):V(0,1,0)).normalize();
    const y=t.clone().cross(x);last=x;
    for(let j=0;j<segments;j++){
      const a=2*pi*j/segments;
      const v=p.clone().addScaledVector(x,radius(width,k)*cos(a)).addScaledVector(y,radius(thick,k)*sin(a));
      vertices.push(v.x,v.y,v.z);
      if(k){
        const i=k*segments+j,l=k*segments+(j+1)%segments;
        ix.push(i-segments,l-segments,i,i,l-segments,l);
      }
    }
  }
  return geometry(vertices,ix);
}
const sphere=new T.SphereGeometry(1,14,10),cube=new T.BoxGeometry(),cyl=new T.CylinderGeometry(1,1,1,20);
const torus=new T.TorusGeometry(1,.05,6,36);
const up=V(0,1,0),transform=new T.Matrix4(),q=new T.Quaternion(),a=V(),b=V(),mat3=new T.Matrix3(),paint=new T.Color();
export function place(bone,base,tip){
  a.copy(base).sub(tip);
  bone.scale.y=a.length();
  bone.quaternion.setFromUnitVectors(up,a.normalize());
  bone.position.copy(tip);
}
// Объединение по подвижным частям, одна команда рендеринга на часть независимо от декора.
export class Studio{
  constructor(){
    this.tones={left:{value:new T.Color(0x1fcbff)},right:{value:new T.Color(0xff398a)},pulse:{value:0}};
    this.material=new T.ShaderMaterial({
      side:T.DoubleSide,uniforms:this.tones,
      vertexShader:`
        attribute vec3 paint;attribute float shine;
        varying vec3 tint,N,P; varying float gloss;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          tint=paint;gloss=shine;N=normalMatrix*normal;P=p.xyz;
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader:`
        varying vec3 tint,N,P;varying float gloss;
        uniform vec3 left,right;uniform float pulse;
        void main(){
          vec3 n=normalize(N),e=normalize(-P);
          if(dot(n,e)<0.) n=-n;
          vec3 edge=mix(left,right,smoothstep(-.38,.6,n.x));
          float l=dot(n,vec3(-.42,.59,.68));
          float rim=pow(1.-clamp(dot(n,e),0.,1.),2.6);
          float glint=pow(max(0.,dot(n,normalize(e+vec3(-.65,1.,.65)))),30.);
          vec3 color=tint*(vec3(.31,.275,.40)+vec3(.74,.70,.66)*smoothstep(-.42,.54,l)+.22*max(0.,l));
          color+=edge*(.13+rim*.94)*(.12+pow(abs(n.x),2.))*(.88+pulse*.52);
          color+=vec3(.44,.49,.86)*pow(max(n.y,0.),6.)*.22;
          color+=min(1.,gloss)*(vec3(.98,.92,1.)*glint*.46+edge*pow(1.-abs(n.z),3.)*.45);
          if(gloss>1.)color=mix(tint,vec3(1.),min(.83,(gloss-1.)*.2+pulse*.12));
          color=mix(color,vec3(.032,.013,.078),smoothstep(6.,32.,length(P))*.52);
          gl_FragColor=vec4(color,1.);
          #include <colorspace_fragment>
        }`});
  }
  build(parent,x=0,y=0,z=0){
    const obj=group(parent,x,y,z);
    const vs=[],ns=[],cs=[],indices=[],surf=[];
    const add=(g,c,position,scale,rot=null,gloss=.12)=>{
      const count=vs.length/3;
      if(typeof c==='string'||typeof c==='number')paint.set(c);else paint.copy(c);
      if(rot?.isQuaternion)q.copy(rot);else q.setFromEuler(new T.Euler(...(rot||[0,0,0])));
      transform.compose(a.set(...position),q,b.set(...scale));mat3.getNormalMatrix(transform);
      const p=g.attributes.position,n=g.attributes.normal;
      for(let i=0;i<p.count;i++){
        a.fromBufferAttribute(p,i).applyMatrix4(transform);
        b.fromBufferAttribute(n,i).applyNormalMatrix(mat3);
        vs.push(a.x,a.y,a.z);ns.push(b.x,b.y,b.z);cs.push(paint.r,paint.g,paint.b);surf.push(gloss);
      }
      if(g.index)for(const i of g.index.array)indices.push(count+i);
      else for(let j=0;j<p.count;j++)indices.push(count+j);
    };
    const rod=(c,p,r,width,gloss)=>{
      const A=V(...p),B=V(...r);
      add(cyl,c,A.clone().lerp(B,.5).toArray(),[width,A.distanceTo(B),width],new T.Quaternion().setFromUnitVectors(up,B.sub(A).normalize()),gloss);
    };
    return {obj,add,rod,

      orb:(...args)=>add(sphere,...args),box:(...args)=>add(cube,...args),drum:(...args)=>add(cyl,...args),
      hoop:(c,p,r,wire,rot=null,l)=>{const g=wire===.05?torus:new T.TorusGeometry(1,wire,6,36);add(g,c,p,[r,r,r],rot,l)},
      curve:(c,p,width,l=.18,thick=width,seg=6,steps=12)=>add(sweep(p,width,thick,seg,steps),c,[0,0,0],[1,1,1],null,l),
      end:()=>{
        const g=new T.BufferGeometry();
        for(const [k,f,m] of [['position',vs,3],['normal',ns,3],['paint',cs,3],['shine',surf,1]])g.setAttribute(k,new T.Float32BufferAttribute(f,m));
        g.setIndex(indices);const mesh=new T.Mesh(g,this.material);obj.add(mesh);return obj;
      }};
  }
}
export {T};


