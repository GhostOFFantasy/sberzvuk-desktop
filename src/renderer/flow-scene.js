/* «Мой поток». Сцена из геометрии и света, без текстур. */
(() => {
  'use strict';
  const palettes = {
    any:       ['#42f4ff', '#6052ff', '#ff89e7'],
    energetic: ['#ffcf66', '#fb364c', '#ff82ed'],
    fun:       ['#ffe888', '#f658aa', '#a384ff'],
    calm:      ['#93ffdf', '#187fda', '#6fe4ff'],
    sad:       ['#a4d4ff', '#4b45cb', '#bb9bff'],
  };
  const amber = {
    any:       ['#ffda88','#ba763b','#ffedca'],
    energetic: ['#ffdf95','#d25224','#ffa063'],
    fun:       ['#ffdb76','#d88357','#ffb3af'],
    calm:      ['#f9e3b8','#698782','#ffe2a1'],
    sad:       ['#c5bfde','#705b73','#fdc582'],
  };
  const rgb = hex => hex.slice(1).match(/../g).map(v => parseInt(v, 16) / 255);
  // 17 полос из уже готового FFT плеера. Симметрично раскладываем их на 102 луча.
  const hz = Float32Array.from({length:18}, (_, i) => 50 * Math.pow(240, i/17));
  const rays = Array.from({length:102}, (_, i) => {
    const a = i * Math.PI / 51;
    return {x:Math.cos(a), y:Math.sin(a), band:Math.floor(Math.min(i,101-i)/3),
      base:.122 + .051*Math.sin(a*7) + .027*Math.cos(a*19) + .096*(i * .61803399 % 1)};
  });
  // Срез полярной сетки идёт от края кнопки к кончику лепестка.
  // Все три рисунка используют одну сетку, поэтому форма меняется и посреди перехода.
  const vertex = `#version 300 es
  precision highp float;
  layout(location=0) in vec2 uv;
  uniform int layer;
  uniform float aspect, time, pulse, energy, opening;
  uniform vec2 mouse, bands;
  uniform vec4 orbit; // масштаб, сдвиг центра, внутренний радиус, режим спектра
  uniform float ray[102];
  uniform vec3 form;
  out vec3 pos;
  out vec2 st;
  out float light;
  const float tau=6.28318530718;
  float hash(float x) { return fract(sin(x*125.37)*4358.134); }
  void main(){
    float i=float(gl_InstanceID);
    float edge=float(gl_VertexID%2)*2.-1.;
    float s=float(gl_VertexID/2)/384.;
    float t=time;
    float mid=bands.x, treble=bands.y;
    float bloom=opening;
    float beat=pulse*bloom;
    light=1.;
    if (layer==4) {
      // Один instanced-вызов, с мягким ореолом по краям каждого луча.
      float a=tau*i/102.;
      vec2 dir=vec2(cos(a),sin(a));
      float u=float(gl_VertexID/2);
      float len=ray[gl_InstanceID];
      float r=orbit.z+.058+len*u;
      pos=vec3(dir*r+vec2(-dir.y,dir.x)*edge*.023,0.);
      st=vec2(u,edge);
      light=.67+len+.14*treble;
    } else if (layer==2) {
      // Два края звуковой волны уходят за границы сцены.
      float x=(2.*s-1.)*aspect;
      float f=i/17.;
      float amp=.134+.064*bloom+.155*energy+.088*orbit.w;
      float y=amp*(.67*sin(x*2.35+t*.8+f*2.8)+.53*cos(4.1*x-t*.58+f*1.76))
              +.12*(f-.5)+.028*mid*sin(11.*x-t*2.+f*4.);
      pos=vec3(x,y+edge*.004,0.);
      light=smoothstep(.33,1.3,abs(x))*(.14+.16*f+.13*treble);
      st=vec2(s,edge);
    } else if (layer==3) {
      float id=float(gl_VertexID)+1.;
      float d=hash(id*1.91);
      float a=t*(.035+d*.07)+tau*hash(id);
      float radius=.57+1.48*hash(id*7.7)+.18*bloom+.065*beat;
      pos=vec3(cos(a)*radius*1.7,sin(a)*radius,0.);
      light=(.27+.63*d)*(.58+.42*cos(a*8.+t*(.9+d)))*(.62+.67*treble);
      gl_PointSize=1.6+3.4*d+treble;
      st=vec2(0.);
    } else {
      bool line=layer==1;
      float v=line ? 1. : uv.y;
      float a=line ? tau*s : uv.x;
      float turn=.13*t+.34*bloom+.07*mid;
      float theta=a+turn+(.42+.24*bloom)*(v-.5)+.052*sin(3.*a+t);
      vec2 dir=vec2(cos(theta),sin(theta));
      float ripple=sin(3.*a+t*.74)+.52*cos(5.*a-.63*t);
      float petals=dot(form,vec3(cos(7.*a+.65*sin(t*.71)),
                                  .46*cos(12.*a-t)+.3*sin(4.*a+t),
                                  cos(3.*a-.77*t)));
      float folded=.608+.027*ripple+.019*cos(2.*a-t*.4)+
                   dot(form,vec3(.014,.057,.066))*petals;
      float opened=.693+.018*ripple+(.116+.046*mid)*petals+.064*energy+.072*beat;
      float outer=mix(folded,opened,bloom);
      float inner=orbit.z+.012*ripple+.013*beat;
      float r=mix(inner,outer,v);
      float relief=.61*sin(4.*a-t+v*2.)+.36*cos(3.*a+t*.69-v*3.);
      float ridge=mix(.83*relief+.17*petals,petals+.27*sin(5.*a+t),bloom);
      float z=sin(v*3.14159)*(.125*ridge+.037*sin(v*9.+a*2.+t))+
              (.075+.032*mid)*v*sin(3.*a+t+v*3.);
      if(line) {
        float arc=.5+.5*sin(i*1.52+t*.88+2.*a);
        float thread=.02+.012*i;
        r+=edge*.004+thread*(.52+.47*arc)+.035*sin(4.*a+i*.45-t);
        light=(.29+.15*arc+.23*treble)*(1.-i*.074);
        st=vec2(a/tau,edge);
      } else {
        st=vec2(a,v);
        light=ridge;
      }
      r+=.016*sin(2.*a+t*.64)*v;
      r=.82+min(r-.82,0.)+.134*tanh(max(0.,r-.82)/.134);
      pos=vec3(dir*r+mouse*z*.34,z);
    }
    float scale=(layer==2 || layer==3) ? 1. : orbit.x;
    gl_Position=vec4(pos.x*scale/aspect,pos.y*scale+orbit.y,-pos.z,1.);
  }`;
  const fragment = `#version 300 es
  precision highp float;
  precision highp int;
  uniform int layer;
  uniform vec3 ice, mid, fire;
  uniform float time, energy, pulse, opening;
  uniform vec2 bands;
  in vec3 pos;
  in vec2 st;
  in float light;
  out vec4 color;
  float glow(float d,float k){return 1./(1.+k*d*d);}
  void main(){
    float hue=.48+.55*pos.x+.17*pos.y+.106*sin(time*.78+3.*pos.y);
    vec3 tint=mix(ice,mid,smoothstep(.02,.55,hue));
    tint=mix(tint,fire,smoothstep(.52,.98,hue));
    if(layer==3) {
      float d=distance(gl_PointCoord,vec2(.5));
      color=vec4(tint+.44,(1.-smoothstep(.0,.48,d))*light);
      return;
    }
    if(layer==4) {
      float d=abs(st.y);
      float hot=1.-smoothstep(.17,.39,d);
      vec3 gold=mix(ice,fire,.2+.8*st.x);
      color=vec4(gold+.12*hot,light*(.78*hot+.2*(1.-d)));
      return;
    }
    if(layer!=0) {
      float glint=pow(.5+.5*cos(st.x*18.84956-time*(layer==1?1.64:.98)),8.);
      color=vec4(tint+.52*glint,(1.-abs(st.y))*light*(.74+.68*glint));
      return;
    }
    vec3 n=normalize(cross(dFdx(pos),dFdy(pos)));
    vec3 r=reflect(vec3(0.,0.,-1.),n);
    float u=st.x, v=st.y;
    float glint=pow(.5+.5*cos(u*3.-time*2.8),9.);
    float soft=sin(u*3.+time*.8+v*5.);
    float h=r.y*.71+r.x*.44+.31*soft-.13;
    float caustic=glow(h-.39,50.)+.72*glow(h+.56,75.);
    float phase=v*187.+3.*sin(u*5.+time)+9.*soft;
    float strand=cos(phase)*(1.-smoothstep(2.2,4.2,fwidth(phase)));
    float edge=glow(v-.987,6500.)+glow(v-.014,7400.);
    float silk=glow(v-.89+.048*soft,480.)+.42*glow(v-.17+.09*light,390.);
    vec3 base=mix(mid,tint,.81+.18*r.z)*(.44+.26*light+.24*r.z+.37*caustic);
    base+=tint*(.14+.098*strand+.145*glint+.11*energy);
    base+=vec3(.86,.95,1.)*(.51*edge+.28*silk+.32*caustic*caustic+.12*glint);
    base+=tint*(bands.y*.28+pulse*.17)*(.32+caustic+silk);
    // Плавно ограничиваем самые яркие участки, сохраняя цвет.
    vec3 over=max(base-.78,vec3(0.));
    color=vec4(base-over+.22*tanh(over/.22),1.);
  }`;

  function createRibbon(gl) {
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    const program = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    // Не ждём драйвер в обработчике навигации. Пока шейдер собирается,
    // страница уже доступна, геометрию можно отправить независимо.
    const loc = {};
    let linked = false;
    function ready() {
      if (linked) return true;
      if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return false;
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Flow shader');
      gl.useProgram(program);
      for (const key of ['layer','bands','opening','form','time','aspect','mouse','pulse','energy','ice','mid','fire','orbit','ray[0]']) {
        loc[key] = gl.getUniformLocation(program, key);
      }
      linked = true;
      return true;
    }
    const rings = 384, sides = 26, stride = sides + 1;
    const points = new Float32Array((rings+1)*stride*2);
    const faces = new Uint16Array(rings*sides*6);
    for (let i = 0, k = 0; i <= rings; i++) {
      for (let j = 0; j <= sides; j++) {
        const a = i*stride+j;
        points[a*2] = Math.PI*2*i/rings;
        points[a*2+1] = j/sides;
        if (j === sides || i === rings) continue;
        faces[k++] = a; faces[k++] = a+stride; faces[k++] = a+1;
        faces[k++] = a+1; faces[k++] = a+stride; faces[k++] = a+stride+1;
      }
    }
    const geometry = gl.createBuffer(), index = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, geometry);
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faces, gl.STATIC_DRAW);
    gl.enable(gl.DEPTH_TEST);
    return {
      ready,
      draw({form, time, x, y, pulse, energy, colors, opening, bands, orbit, lengths, zvuk}) {
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.uniform1f(loc.aspect, gl.drawingBufferWidth / gl.drawingBufferHeight);
        gl.uniform1f(loc.time, time);
        gl.uniform1f(loc.pulse, pulse);
        gl.uniform1f(loc.energy, energy);
        gl.uniform2f(loc.mouse, x, y);
        gl.uniform3fv(loc.form, form);
        gl.uniform3fv(loc.ice, colors[0]);
        gl.uniform3fv(loc.mid, colors[1]);
        gl.uniform3fv(loc.fire, colors[2]);
        gl.uniform1f(loc.opening, opening);
        gl.uniform2fv(loc.bands, bands);
        gl.uniform4f(loc.orbit, orbit[0], orbit[1], orbit[2], zvuk ? 1 : 0);
        if (zvuk) gl.uniform1fv(loc['ray[0]'], lengths);
        if (!zvuk) {
          gl.uniform1i(loc.layer, 0);
          gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0);
        }
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        if (zvuk) {
          gl.uniform1i(loc.layer, 4);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, rays.length);
        } else {
          gl.uniform1i(loc.layer, 1);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2*(rings+1), 9);
        }
        gl.uniform1i(loc.layer, 2);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2*(rings+1), 18);
        gl.uniform1i(loc.layer, 3);
        gl.drawArrays(gl.POINTS, 0, 216);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      },
      dispose() {
        gl.deleteBuffer(geometry);
        gl.deleteBuffer(index);
        gl.deleteProgram(program);
      },
    };
  }
  // Та же радиальная композиция в Canvas 2D без шейдеров.
  function createThreads(ctx) {
    const { canvas } = ctx;
    return {
      draw({form, time, x, y, pulse, energy, colors, opening, bands, orbit, lengths, zvuk}) {
        const {width:w, height:h} = canvas;
        ctx.clearRect(0, 0, w, h);
        ctx.save();
        ctx.translate(w/2, h*(1-orbit[1])/2);
        const size = Math.min(w,h)*orbit[0]/2;
        ctx.scale(size, -size);
        const gradient = ctx.createLinearGradient(-.78,0,.78,0);
        colors.forEach((c,i) => gradient.addColorStop(i/2,`rgb(${c.map(n=>Math.round(n*255)).join(',')})`));
        ctx.strokeStyle = gradient;
        ctx.lineWidth = 1.6/size;
        ctx.globalCompositeOperation = 'lighter';
        if (zvuk) {
          ctx.globalAlpha=.22;
          ctx.lineWidth=.85/size;
          const span=w/size;
          for(let k=0;k<12;k++) {
            ctx.beginPath();
            for(let j=0;j<=128;j++) {
              const s=j/128-.5;
              const amp=(.13+.16*Math.cos(s*6.7))*(1+energy);
              ctx.lineTo(s*span,amp*(.56*Math.sin(11*s+.15*k+time)+.45*Math.cos(18*s-.17*k+time)));
            }
            ctx.stroke();
          }
          ctx.lineWidth=1.75/size;
          ctx.globalAlpha=.92;
          ctx.lineCap='round';
          ctx.beginPath();
          const r=orbit[2]+.058;
          for(let i=0;i<rays.length;i++) {
            const {x:dx,y:dy}=rays[i];
            ctx.moveTo(dx*r,dy*r);
            ctx.lineTo(dx*(r+lengths[i]),dy*(r+lengths[i]));
          }
          ctx.stroke();
          ctx.restore();
          return;
        }
        const [a,b,c] = form;
        const [mid,high] = bands;
        for (let k=0; k<=39; k++) {
          const v = k/34;
          ctx.beginPath();
          ctx.globalAlpha = Math.min(1, .32+.39*Math.pow(Math.cos(k/7+time),4)+high*.3);
          for (let j=0; j<=180; j++) {
            const u=j*Math.PI/90;
            const angle=u+.15*time+.36*opening+v*.54;
            const lobes=a*Math.cos(7*u)+b*.65*Math.cos(12*u-time)+c*Math.cos(3*u);
            const rest=.6+.037*Math.cos(3*u+time)+(.018*a+.057*b+.066*c)*lobes;
            const open=.7+.06*(energy+pulse)+(.11+.045*mid)*lobes;
            const r=Math.min(.945,orbit[2]+v*(rest+(open-rest)*opening-orbit[2])+.03*Math.sin(4*u-time+v*5));
            ctx.lineTo(r*Math.cos(angle)+x*.042*v, r*Math.sin(angle)+y*.042*v);
          }
          ctx.stroke();
        }
        ctx.restore();
      },
      dispose() {},
    };
  }

  // Краткий возврат на вкладку не требует компиляции шейдера заново.
  // Держим только один контекст, без буфера экрана, наблюдателей и цикла рисования.
  let spare = null;
  function release({gl, renderer}) {
    renderer.dispose();
    if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  function dropSpare() {
    if (!spare) return;
    clearTimeout(spare.timer);
    release(spare);
    spare = null;
  }
  const background = () => document.hidden || document.body.classList.contains('win-hidden');
  const onVisibility = () => { if (background()) dropSpare(); };
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('zg:window-visibility', onVisibility);

  function mount(stage, signal) {
    let canvas = stage.querySelector('canvas');
    const dual = stage.hasAttribute('data-provider');
    const play = stage.querySelector('.nf-play');
    const forms = stage.querySelector('.nf-forms');
    let renderer, gl;
    if (spare && (spare.gl.isContextLost() || document.body.classList.contains('perf-eco'))) dropSpare();
    if (spare) {
      clearTimeout(spare.timer);
      canvas.replaceWith(spare.canvas);
      ({canvas, renderer, gl} = spare);
      spare = null;
    } else {
      try {
        gl = canvas.getContext('webgl2', {alpha:true, antialias:true});
        if (gl) renderer = createRibbon(gl);
      } catch { /* Компиляция может быть недоступна на старых драйверах. */ }
    }
    if (!renderer) {
      if (gl) {
        const fresh = canvas.cloneNode();
        canvas.replaceWith(fresh);
        canvas = fresh;
        gl = null;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        if (forms) forms.hidden = true;
        return { shape() {}, update() {} };
      }
      renderer = createThreads(ctx);
    }
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const state = {time:0, x:0, y:0, energy:0, pulse:0, opening:0, bands:[0,0], form:[1,0,0], colors:palettes.any.map(rgb),
      orbit:[1,dual ? .14 : 0,.324], zvuk:stage.dataset.provider==='zvuk', lengths:new Float32Array(rays.length)};
    const levels=new Float32Array(17);
    let tx=0, ty=0, shape=0, from=state.form.slice(), blend=1, mood;
    let source=state.colors, target=state.colors, fade=1;
    let visible=false, reduced=false, eco=false, live=false, active=false, lost=false;
    let frame=0, last=0, due=0, speed=.42, progress=0;
    const ease = t => t*t*(3-2*t);
    const mix = (a,b,t) => a+(b-a)*t;
    function schedule() {
      if (active && !frame) frame = requestAnimationFrame(paint);
    }
    function paint(now) {
      frame = 0;
      if (!active) return;
      if (now+1 < due) return schedule();
      if (gl) {
        if (gl.isContextLost()) return;
        try {
          if (!renderer.ready()) return schedule();
        } catch {
          // Ошибка при асинхронной компиляции. Оставляем интерактивный 2D-вариант.
          const fresh = canvas.cloneNode();
          const ctx = fresh.getContext('2d');
          if (!ctx) { if (forms) forms.hidden = true; return; }
          resizeObs.unobserve(canvas);
          intersection.unobserve(canvas);
          Viz.audioConsumers.delete(canvas);
          canvas.replaceWith(fresh);
          release({gl, renderer});
          gl = null;
          canvas = fresh;
          renderer = createThreads(ctx);
          resizeObs.observe(canvas);
          intersection.observe(canvas);
          resize();
          return refresh();
        }
      }
      const dt = last ? Math.min(.066,(now-last)/1000) : .016;
      last = now;
      const respond = live && !reduced;
      const power = respond ? .78*Viz.bass+.22*Viz.level : 0;
      // Направление меняется без сброса времени, даже при коротких нажатиях.
      const targetOpen = live ? 1 : 0;
      progress = reduced || eco ? targetOpen :
        Math.max(0,Math.min(1,progress+(live ? dt/.77 : -dt/.64)));
      state.opening = ease(progress);
      const mid = respond ? Math.min(1,Viz.spectrumBand(300,2000)*1.6) : 0;
      const high = respond ? Math.min(1,Viz.spectrumBand(4200,10000)*2.5) : 0;
      state.bands[0] = mix(state.bands[0],mid,1-Math.exp(-dt*12));
      state.bands[1] = mix(state.bands[1],high,1-Math.exp(-dt*18));
      const beat = respond ? Viz.beat : 0;
      const smooth = 1-Math.exp(-dt*7);
      state.energy = mix(state.energy,power,smooth);
      state.pulse = mix(state.pulse,beat,1-Math.exp(-dt*(beat>state.pulse?25:8)));
      state.x = mix(state.x,tx,smooth);
      state.y = mix(state.y,ty,smooth);
      speed = mix(speed,live ? 1.12+state.energy*.65 : .42,smooth);
      if (!reduced && (!eco || live)) state.time += dt*speed;
      if (reduced || (eco && !live)) {
        state.x=state.y=state.energy=state.pulse=0;
        state.bands.fill(0);
      }
      if (blend<1) {
        blend = reduced || eco ? 1 : Math.min(1,blend+dt/.92);
        for (let i=0;i<3;i++) state.form[i] = mix(from[i],i===shape?1:0,ease(blend));
      }
      if (fade<1) {
        fade = reduced || eco ? 1 : Math.min(1,fade+dt/.72);
        state.colors = target.map((c,i)=>c.map((n,j)=>mix(source[i][j],n,ease(fade))));
      }
      if (state.zvuk) {
        for(let i=0;i<levels.length;i++) {
          const n=respond ? Math.min(1,Viz.spectrumBand(hz[i],hz[i+1])*(1.15+.09*i)) : 0;
          levels[i]=respond ? mix(levels[i],n,1-Math.exp(-dt*(n>levels[i]?24:8))) : 0;
        }
        for(let i=0;i<rays.length;i++) {
          const {band,base}=rays[i];
          const breathe=.035*Math.sin(i*.37+state.time*2.2);
          state.lengths[i]=Math.min(.887-state.orbit[2],base+breathe+.185*levels[band]+.055*state.pulse);
        }
      }
      renderer.draw(state);
      const moving = progress!==targetOpen || blend<1 || fade<1 || Math.abs(tx-state.x)+Math.abs(ty-state.y)>.01;
      // Активная сцена и смена формы идут в такт дисплею.
      const fps = eco ? 24 : dual ? (gl ? 60 : 30) : !gl ? 60 : live || moving ? 0 : 30;
      due = fps ? Math.max(due+1000/fps,now+550/fps) : now;
      if (!reduced && (dual ? live || moving : !eco || live || blend<1 || fade<1)) schedule();
    }
    function resize() {
      const w=canvas.clientWidth, h=canvas.clientHeight;
      if (!w || !h) return;
      if (dual) {
        const diameter=play?.offsetWidth || 92;
        state.orbit[0]=Math.min(.84,3.54*diameter/h);
        state.orbit[2]=Math.min(.47,Math.max(.324,1.08*diameter/(h*state.orbit[0])));
        schedule();
      }
      const scale=Math.min(Math.max(devicePixelRatio, gl ? 1.18 : 1), eco ? 1 : 1.55, Math.sqrt(780000/(w*h)));
      const width=Math.round(w*scale), height=Math.round(h*scale);
      if (canvas.width!==width || canvas.height!==height) {
        canvas.width=width;
        canvas.height=height;
        schedule();
      }
    }
    function refresh() {
      const body=document.body.classList;
      reduced=motion.matches || body.contains('reduce-motion');
      const low=body.contains('perf-eco');
      if (low!==eco) { eco=low; resize(); }
      if (eco || reduced) tx=ty=0;
      active=visible && !stage.hidden && !lost && !signal.aborted && !document.hidden &&
        !body.contains('np-open') && !body.contains('np-moving') && !body.contains('recap-film-open') && !body.contains('win-hidden') && !body.contains('ui-scrolling');
      if (active && live && !reduced) Viz.audioConsumers.add(canvas);
      else Viz.audioConsumers.delete(canvas);
      if (!active || reduced) {
        cancelAnimationFrame(frame);
        frame=last=due=0;
      }
      schedule();
    }
    const resizeObs=new ResizeObserver(resize);
    const intersection=new IntersectionObserver(([entry])=>{ visible=entry.isIntersecting; refresh(); });
    let skin;
    const classes=new MutationObserver(()=>{
      if(skin!==document.body.dataset.skin) scene.update(live,mood);
      else refresh();
    });
    resizeObs.observe(canvas);
    if (dual && play) resizeObs.observe(play);
    intersection.observe(canvas);
    classes.observe(document.body,{attributes:true,attributeFilter:['class','data-skin']});
    document.addEventListener('visibilitychange',refresh,{signal});
    motion.addEventListener('change',refresh,{signal});
    canvas.addEventListener('webglcontextlost', e=>{
      if (e.target !== canvas) return;
      e.preventDefault();
      lost=true;
      refresh();
    },{signal});
    canvas.addEventListener('webglcontextrestored',e=>{
      if (e.target !== canvas) return;
      renderer=createRibbon(gl);
      lost=false;
      refresh();
    },{signal});
    const deck=stage.querySelector('.nf-deck') || stage;
    deck.addEventListener('pointermove',e=>{
      if (reduced || eco || (dual && (!live || state.zvuk))) return;
      const bounds=canvas.getBoundingClientRect();
      tx=(e.clientX-bounds.left)/bounds.width*2-1;
      ty=1-(e.clientY-bounds.top)/bounds.height*2;
    },{signal});
    deck.addEventListener('pointerleave',()=>{tx=ty=0;},{signal});
    signal.addEventListener('abort',()=>{
      refresh();
      resizeObs.disconnect();
      intersection.disconnect();
      classes.disconnect();
      if (!gl || lost || gl.isContextLost() || eco || background()) {
        release({gl, renderer});
        return;
      }
      dropSpare();
      for (const animation of canvas.getAnimations()) animation.cancel();
      canvas.remove();
      canvas.width = canvas.height = 1;
      spare = {canvas, renderer, gl, timer: setTimeout(dropSpare, 15000)};
    },{once:true});
    const scene = {
      shape(value) {
        if (value===shape) return;
        from=state.form.slice();
        shape=value;
        blend=0;
        schedule();
      },
      update(playing, value) {
        if (signal.aborted) return;
        const zvuk=stage.dataset.provider==='zvuk';
        if (zvuk!==state.zvuk) {
          state.zvuk=zvuk;
          levels.fill(0);
          state.x=state.y=tx=ty=0;
          due=0;
        }
        if (dual && !playing) tx=ty=0;
        live=playing;
        const nextSkin=document.body.dataset.skin;
        if (dual) value='any';
        if (mood!==value || skin!==nextSkin) {
          skin=nextSkin;
          const initial=mood==null;
          mood=value;
          const range=skin==='agata' ? amber : palettes;
          const signature=skin==='miku' ? ['#79fff0','#00b9c9','#ff67aa'] : ['#b2ffef','#7ebccb','#f9d1ff'];
          const palette=skin!=='agata' && mood==='any' ? signature : Object.hasOwn(range,mood) ? range[mood] : range.any;
          source=state.colors;
          target=palette.map(rgb);
          fade=initial ? 1 : 0;
          if (initial) state.colors=target;
          const glow=stage.querySelector('.nf-light');
          const crossfade=glow && !initial && !reduced && !eco;
          const before=crossfade ? getComputedStyle(glow).backgroundImage : null;
          palette.forEach((color,i)=>stage.style.setProperty('--nf-c'+i,color));
          if (crossfade) {
            const old=stage.querySelector('.nf-afterglow');
            old.style.backgroundImage=before;
            old.getAnimations().forEach(a=>a.cancel());
            old.animate([{opacity:1},{opacity:0}],{duration:700,easing:'ease-in-out'});
          }
        }
        refresh();
      },
    };
    return scene;
  }
  window.FlowScene = { mount };
})();
