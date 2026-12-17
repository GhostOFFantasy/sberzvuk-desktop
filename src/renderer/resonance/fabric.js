// Дополнительные детали к PBR-материалу из GLB. Координаты привязаны к
// костюму до скиннинга, поэтому при растяжении швы и узор движутся вместе.
export function fabric(shader,tones){
  shader.uniforms.panelLeft=tones.left;
  shader.uniforms.panelRight=tones.right;
  shader.vertexShader='varying vec3 suitPoint;\n'+shader.vertexShader.replace(
    '#include <begin_vertex>', '#include <begin_vertex>\n suitPoint=position;');
  shader.fragmentShader=`
    varying vec3 suitPoint;
    uniform vec3 panelLeft,panelRight;
  `+shader.fragmentShader
    .replace('#include <map_fragment>',`
      #include <map_fragment>
      // Родной цвет и рисунок загружаются напрямую из атласа Sugar.
      float pigment=1.-smoothstep(.032,.19,diffuseColor.g);
      vec3 s=vec3(abs(suitPoint.x),suitPoint.yz);
    `)
    .replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor+=.072-.117*pigment;
    `)
    .replace('#include <opaque_fragment>',`
      // Широкий скользящий блик на плетении. Не отражаем прямые
      // полосы прожекторов на ткани и не используем второй проход сцены.
      vec3 eye=normalize(vViewPosition);
      vec3 ray=inverseTransformDirection(reflect(-eye,normal),viewMatrix);
      float left=pow(max(0.,dot(ray,vec3(-.856,.218,.468))),8.);
      float right=pow(max(0.,dot(ray,vec3(.891,.294,.345))),9.);
      vec3 rim=mix(panelLeft,panelRight,smoothstep(-.76,.76,ray.x));
      float edge=pow(1.-clamp(dot(eye,normal),0.,1.),3.);
      vec3 clothGlint=(left*mix(vec3(1.),panelLeft,.45)+right*mix(vec3(1.),panelRight,.45))* .034;
      float graze=pow(max(0.,dot(ray,vec3(-.396,.788,.471))),10.);
      vec3 softBox=mix(vec3(.99,.88,.79),panelLeft,.17)*graze;
      outgoingLight+=clothGlint+edge*(.015+.111*rim)+softBox*(.018+.016*pigment);
      // Мягкая тень на внутренней стороне ног учитывает натяжение ткани.
      float hollow=(1.-smoothstep(.010,.060,s.x))*(1.-smoothstep(.764,.815,s.y));
      outgoingLight*=1.-.38*hollow;
      vec3 peak=max(outgoingLight-.65,0.);
      outgoingLight=min(outgoingLight,vec3(.65))+peak/(1.+2.65*peak);
      #include <opaque_fragment>
    `);
}

// Деформируем общую поверхность тела и костюма в координатах привязки.
// Для каждой зоны берём производную того же смещения. Так при движении
// нормаль и касательная меняются вместе с силуэтом, сохраняя свет на ткани.
export function fitMotion(shader,soft,strain){
  shader.uniforms.inertia=soft;
  shader.uniforms.strain=strain;
  shader.vertexShader=`
    uniform vec3 inertia[4];
    uniform vec2 strain;
    void bend(inout vec3 shift,inout mat3 J,vec3 p,vec3 center,vec3 span,
              vec3 value,vec3 sideGradient){
      vec3 r=(p-center)/span;
      float w=max(0.,1.-dot(r,r));
      vec3 g=-4.*w*r/span;
      g.x*=position.x/p.x;
      shift+=w*w*value;
      J+=outerProduct(value,g)+outerProduct(w*w*sideGradient,vec3(1.,0.,0.));
    }
  `+shader.vertexShader.replace('#include <beginnormal_vertex>',`
    #include <beginnormal_vertex>
    mat3 J=mat3(1.);
    vec3 shift=vec3(0.);
    float x=position.x;
    float u=clamp(.5+x/.10,0.,1.);
    float blendSide=u*u*(3.-2.*u);
    float slope=60.*u*(1.-u);
    // Расстояние от средней линии непрерывно и на шве комбинезона.
    float dx=sqrt(x*x+.000036);
    vec3 p=vec3(dx,position.yz);
    vec3 a=mix(inertia[0],inertia[1],blendSide);
    vec3 b=mix(inertia[2],inertia[3],blendSide);
    if(position.y> .945){
      bend(shift,J,p,vec3(.055,1.097,.097),vec3(.085,.096,.092),a,slope*(inertia[1]-inertia[0]));
    }else if(position.y> .458){
      bend(shift,J,p,vec3(.088,.797,-.091),vec3(.12,.143,.141),b,slope*(inertia[3]-inertia[2]));
      // Контур квадрицепса при сгибании колена после установки стопы.
      float load=mix(strain.x,strain.y,blendSide);
      vec3 flex=load*vec3(sign(x)*.00165,.0006,.0032);
      bend(shift,J,p,vec3(.108,.623,.041),vec3(.068,.155,.069),flex,vec3(0.));
    }
    mat3 cofactor=mat3(cross(J[1],J[2]),cross(J[2],J[0]),cross(J[0],J[1]));
    objectNormal=normalize(cofactor*objectNormal);
    #ifdef USE_TANGENT
      objectTangent=normalize(J*objectTangent);
    #endif
  `).replace('#include <begin_vertex>',`
    #include <begin_vertex>
    transformed+=shift;
  `);
}
