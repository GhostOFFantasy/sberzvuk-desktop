'use strict';
/* Главная. Сцены делят анализатор плеера, наблюдатели и цикл отрисовки. */
window.HomeAtmosphere = (() => {
  const TAU = 2 * Math.PI;
  const { sin, cos, abs, min, max } = Math;
  const clamp = x => Math.min(1, Math.max(0, x));
  const wrap = x => x - Math.floor(x);
  function theme(mood, hour = new Date().getHours()) {
    if (mood === 'energetic') return { sky: 'day', effect: 'wind' };
    if (mood === 'fun') return { sky: 'day', effect: 'bloom' };
    if (mood === 'calm') return { sky: 'night', effect: 'aurora' };
    if (mood === 'sad') return { sky: 'night', effect: 'rain' };
    if (hour < 5 || hour >= 22) return { sky: 'night', effect: 'stars' };
    if (hour < 12) return { sky: 'sky', effect: 'dawn' };
    if (hour < 18) return { sky: 'day', effect: 'gold' };
    return { sky: 'sky', effect: 'sunset' };
  }

  // Постоянные траектории. Пауза останавливает время без пересоздания частиц.
  function particles() {
    let seed = 43091;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    return Array.from({ length: 92 }, (_, i) => ({
      offset: random(), x: random(), y: random(), speed: .62 + .83 * random(),
      size: .4 + .95 * random(), phase: random() * TAU, layer: i % 3,
    }));
  }
  function flare(ctx, x, y, radius, color, strength) {
    ctx.globalAlpha = clamp(strength);
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(.24, color + '83');
    gradient.addColorStop(1, color + '00');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }
  function star(ctx, x, y, r, angle, color) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(.075*r, -.1*r, .72*r, 0);
    ctx.quadraticCurveTo(.075*r, .1*r, 0, r);
    ctx.quadraticCurveTo(-.075*r, .1*r, -.72*r, 0);
    ctx.quadraticCurveTo(-.075*r, -.1*r, 0, -r);
    ctx.fill();
    ctx.restore();
  }

  function aurora(ctx, w, h, time, pulse) {
    // Маленький буфер со световыми полосами. Интерполяция смягчает края без blur на весь баннер.
    const field = ctx.auroraField || (ctx.auroraField = document.createElement('canvas'));
    if (field.width !== 224) {
      field.width = 224;
      field.height = 60;
    }
    const sky = field.getContext('2d');
    if (!sky) return;
    sky.clearRect(0, 0, field.width, field.height);
    for (let k = 0; k < 2; k++) {
      const curtain = sky.createLinearGradient(0, -27, 0, 6);
      curtain.addColorStop(0, '#535def00');
      curtain.addColorStop(.64, k ? '#8670ff51' : '#1edcca5c');
      curtain.addColorStop(.81, k ? '#8dd8ff9f' : '#66ffb9b8');
      curtain.addColorStop(1, '#2eb7ff00');
      sky.fillStyle = curtain;
      for (let i = 0; i < field.width; i++) {
        const u = i / field.width;
        const wave = 11 * sin(11 * u + .36 * time + k * 1.9) + 2.8 * cos(24 * u + .46 * time);
        const intensity = .39 + .12 * sin(u * 30 + .55 * time) + .13 * sin(u * 51 - .63 * time);
        sky.globalAlpha = min(1, u * 8) * intensity * (.74 + .26 * sin(93 * u - time)) * (.88 + .31 * pulse);
        sky.setTransform(1, 0, 0, 1, i, 19 + 8 * k + wave);
        sky.fillRect(0, -28, 1, 35);
      }
      sky.resetTransform();
    }
    ctx.globalAlpha = .78;
    ctx.drawImage(field, w * .26, 0, w * .74, h * .58);
    // Редкая падающая звезда. Хвост появляется и исчезает вместе с ней.
    const f = wrap((time + 1.7) / 8.3) * 6;
    if (f >= 1) return;
    const x = w * (.73 - .32 * f), y = h * (.02 + .36 * f);
    const length = h * (.22 + .18 * sin(f * Math.PI));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-.36);
    ctx.globalAlpha = sin(f * Math.PI) * .88;
    const tail = ctx.createLinearGradient(0, 0, length, 0);
    tail.addColorStop(0, '#ffffff');
    tail.addColorStop(.36, '#a7f6ff78');
    tail.addColorStop(1, '#93d3ff00');
    ctx.fillStyle = tail;
    ctx.beginPath();
    ctx.moveTo(0, -1.3);
    ctx.lineTo(length, 0);
    ctx.lineTo(0, 1.3);
    ctx.fill();
    star(ctx, 0, 0, h * .014, .5, '#fff');
    ctx.restore();
  }

  function petal(ctx, x, y, r, phase, pink, depth) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(.72 * sin(phase) - .6);
    ctx.scale(r, r * (.22 + .78 * abs(cos(phase * .73))));
    ctx.fillStyle = pink ? ['#ffa0b2', '#ffd3cb', '#ff7596'][depth] : ['#ffc471', '#ff9150', '#ffe8af'][depth];
    ctx.beginPath();
    ctx.moveTo(-1, .18);
    ctx.bezierCurveTo(-.47, -.08, -.4, -.95, .84, -.36);
    ctx.bezierCurveTo(.56, .48, .16, .6, -1, .18);
    ctx.fill();
    ctx.fillStyle = '#fff5cb99';
    ctx.beginPath();
    ctx.moveTo(-1, .18);
    ctx.quadraticCurveTo(.14, .21, .84, -.36);
    ctx.quadraticCurveTo(.26, .55, -1, .18);
    ctx.fill();
    ctx.restore();
  }

  function wind(ctx, dust, w, h, time, effect, light, pulse) {
    const rain = effect === 'rain', bloom = effect === 'bloom', fast = effect === 'wind';
    const petals = fast || bloom || effect === 'gold' || effect === 'sunset';
    const speed = rain ? .87 : fast ? .235 : bloom ? .139 : .08;
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < (rain ? dust.length : petals ? 16 : 0); i++) {
      const p = dust[i], f = wrap(time * speed * p.speed + p.offset);
      const phase = p.phase + time * (1.3 + p.speed);
      const size = p.size * (p.layer === 2 ? 1.5 : .85);
      if (rain) {
        const x = (.29 + .85 * p.x - f * .16) * w, y = (f * 1.25 - .15) * h;
        const length = h * .081 * size;
        ctx.globalAlpha = .18 * p.size + .08 * pulse;
        ctx.lineWidth = max(.5, size * h * .0019);
        ctx.strokeStyle = light;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + length * .37, y - length);
        ctx.stroke();
      } else {
        const x = w * (1.03 - .69 * f);
        const y = h * (p.y * .96 + .08 * sin(phase) + .09 * sin(f * TAU + p.phase) - .11 * f);
        ctx.globalAlpha = (.54 + .3 * p.layer / 2) * sin(Math.PI * f);
        petal(ctx, x, y, h * size * (bloom ? .028 : .019), phase, bloom, p.layer);
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < (rain ? 12 : 54); i++) {
      const p = dust[i], f = wrap(p.offset + time * p.speed * (fast ? .17 : .057));
      const x = w * (1.04 - .72 * f);
      const y = h * (.08 + p.y - .23 * f + .068 * sin(time * .84 + p.phase + 4 * f));
      const spark = (.5 + .5 * sin(time * 1.7 * p.speed + p.phase)) ** 3;
      const r = h * (.0028 + p.layer * .0015) * p.size;
      const a = sin(Math.PI * f) * (.39 + .54 * spark) * (rain ? .52 : 1);
      if (i % 6 === 0) flare(ctx, x, y, 8 * r, light, a * .38);
      ctx.globalAlpha = clamp(a + pulse * .12);
      if (i % 4 === 0) star(ctx, x, y, r * (3 + spark * 2), p.phase * .06, light);
      else {
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
      }
    }
  }

  // Геометрия сцены в координатах исходного арта 2172 × 724.
  const deckLights = {
    dawn: ['#ffe566','#61ecff'], gold: ['#ffe566','#61ecff'], sunset: ['#ff854d','#ffce5a'],
    stars: ['#74e9ff','#bca4ff'], wind: ['#ff783c','#fff071'], bloom: ['#ff75b9','#84fff9'],
    aurora: ['#66ffed','#6cbaff'], rain: ['#9d9fff','#58baff'],
  };
  const pads = [
    [1948,574], [2017,583], [1994,560], [2053,549],
    [2089,557], [2076,528], [2141,535], [2145,510],
  ];
  const pins = [[945,236],[1083,163],[1139,373],[1664,448],[1943,421],[1561,12],[1651,26]];

  function speaker(ctx, x, y, time, pulse, color, behind) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-.38);
    ctx.scale(.82, 1);
    flare(ctx, 0, 5, 105, color, .14 + .5*pulse);
    // Только верхняя половина левой колонки видна за Линдверной.
    if (behind) {
      ctx.beginPath();
      ctx.rect(-110, -115, 145, 107);
      ctx.clip();
    }
    for (let i=0; i<2; i++) {
      const p = wrap(time * .93 + i * .5);
      ctx.globalAlpha = (.45 + .55*pulse) * (1-p);
      ctx.lineWidth = 2.5 + pulse*3;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.arc(0,0,41 + p*56 + 4*pulse,0,TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  function turntable(ctx, time, pulse, color) {
    ctx.save();
    // Блики проходят по открытой части дорожек под рукой и обходят шпиндель.
    ctx.beginPath();
    ctx.moveTo(1595,628); ctx.lineTo(2090,595); ctx.lineTo(2104,724);
    ctx.lineTo(1595,724); ctx.closePath(); ctx.clip();
    ctx.translate(1574,698);
    ctx.rotate(-.105);
    ctx.scale(1,.164);
    for (let i=0; i<12; i++) {
      const angle = wrap(.54*time + i*.413) * TAU;
      ctx.beginPath();
      ctx.arc(0,0,i<2 ? 72+i*46 : 206+29*(i-2),angle,angle+.28+i*.032);
      ctx.strokeStyle = i%3 ? '#ffe9cf' : color;
      ctx.globalAlpha = (.42 + .51*pulse);
      ctx.lineWidth = i<2 ? 20 : 9;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Сегменты на ободе ближней колонки. Слева от них оставляем место для управления.
  function meter(ctx, edge, time, pulse, mid, high, warm, cool) {
    if (edge > 545) return;
    const angle = .8, c = cos(angle), s = sin(angle);
    const x = 291, y = 391;
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(angle);
    ctx.scale(1,.61);
    for (let i=0; i<34; i++) {
      const f = i/33, a = -2.49+2.38*f;
      const u = cos(a), v = sin(a);
      const room = clamp((x+275*(c*u-.61*s*v)-edge)/90);
      if (!room) continue;
      const band = f<.35 ? high : f<.67 ? mid : pulse;
      const wave = (.5+.5*sin(i*.61-6*time)) * (.48+.52*cos(i*.36+time*4));
      const r = 268, peak = r + 7 + (24+40*band)*wave + 31*band;
      ctx.strokeStyle = (i<9 || i>27) ? cool : warm;
      ctx.globalAlpha = (.38+.52*band)*room*sin(f*Math.PI);
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.moveTo(r*u,r*v);
      ctx.lineTo(peak*u,peak*v);
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderMix(ctx, dust, image, effect, t, pulse, mid, high) {
    const [warm,cool] = deckLights[effect];
    const tempo = effect === 'wind' ? 1.24 : effect === 'aurora' || effect === 'rain' ? .73 : 1;
    const time = t * tempo;
    ctx.save();
    ctx.translate(image.x, image.y);
    ctx.scale(image.w/2172, image.h/724);
    ctx.globalCompositeOperation = 'lighter';
    meter(ctx,image.edge,time,pulse,mid,high,warm,cool);
    speaker(ctx,954,160,time,pulse,warm,true);
    speaker(ctx,1980,127,time,pulse,warm,false);
    turntable(ctx,time,pulse,cool);
    // Вращающийся прожектор, короткие световые акценты на металле и пэдах.
    ctx.save();
    ctx.translate(1440,22);
    ctx.rotate(.48+.22*sin(.89*time));
    ctx.scale(.21,1);
    flare(ctx,0,0,535,warm,.19+.24*pulse);
    ctx.restore();
    for (let i=0; i<pads.length; i++) {
      const [x,y] = pads[i];
      const hit = max(0,1-wrap(time*.62-i*.375)*5);
      const strength = clamp(hit*(.62+.32*pulse+.45*mid));
      if (strength > 0) {
        flare(ctx,x,y,66,i%2 ? cool : warm,strength);
        ctx.globalAlpha = strength;
        star(ctx,x,y,17,.97,'#fff');
      }
    }
    for (let i=0; i<pins.length; i++) {
      const [x,y] = pins[i];
      const flash = clamp((.5+.5*cos(time*2.8 + i*3.85)) ** 6 * (.78+.62*high));
      if (flash<.02) continue;
      flare(ctx,x,y,55,warm,flash*(.46+.45*pulse));
      ctx.globalAlpha = flash;
      star(ctx,x,y,23+16*pulse,.23*time+i,'#fff8d3');
    }
    // Световые штрихи в просвете между ведущей и вокалисткой, вдали от лиц.
    for (let i=0; i<24; i++) {
      const p = dust[i], f = wrap(p.offset+time*p.speed*.22);
      const x = 1105+300*p.x+219*f, y = 582-623*f;
      ctx.strokeStyle = i%2 ? warm : cool;
      ctx.globalAlpha = sin(Math.PI*f)*(.36+.48*pulse);
      ctx.lineWidth = 1+p.layer;
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.lineTo(x+p.size*7,y-p.size*17);
      ctx.stroke();
    }
    ctx.restore();
  }

  function mount(scene, signal, updateGreeting) {
    const canvas = scene.querySelector('.nh-atmosphere');
    const ctx = canvas.getContext('2d');
    const front = scene.querySelector('.nh-art');
    const pills = scene.querySelector('.nh-moods');
    const backdrop = scene.querySelector('.nh-backdrop');
    const video = scene.querySelector('.nh-video');
    let prism = null;
    const tape = () => !prism && scene.dataset.stage==='tape';
    const isMix = () => scene.dataset.stage === 'mix';
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const dust = particles();
    const nova = NovaWallpaper.create(scene,{star,flare,aurora,wind,dust});
    let selected = theme(App.settings.wave?.mood);
    let rect, visible = false, running = false, t = 0, pulse = 0, last = 0, due = 0;
    let frame = 0, timer, mid = 0, high = 0, near = false;
    // Считаем только реальные пропуски на быстром дисплее. На обычных 60 Гц
    // фон идёт в темпе монитора. После перегрузки даём GPU время восстановиться.
    let samples = 0, slow = 0, half = false, callbackAt = 0, stableSince = 0;
    const active = () => !tape() && !document.body.classList.contains("ns-open") && !signal.aborted && visible && !!rect && !!ctx && !document.hidden &&
      !motion.matches && !document.body.matches('.reduce-motion,.perf-eco,.win-hidden,.np-open,.np-moving,.recap-film-open,.ui-scrolling');

    function draw() {
      if (tape() || !ctx || !rect || signal.aborted) return;
      if (prism) {
        const reduced = motion.matches || document.body.matches('.reduce-motion,.perf-eco');
        prism.draw(running, pulse, mid, high, reduced);
        return;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (rect.mix) renderMix(ctx, dust, rect.mix, selected.effect, t, pulse, mid, high);
      else nova.stage(ctx,selected.effect,running);
    }
    function schedule() {
      if (!frame && (running || nova.winking)) frame = requestAnimationFrame(tick);
    }
    function tick(now) {
      frame = 0;
      const delta = now - callbackAt;
      if (callbackAt && delta < 80) {
        samples++;
        if (delta > 12) slow++;
      }
      callbackAt = now;
      if (samples >= 60) {
        if (slow >= 15 && slow < samples - 4) half = true;
        if (half && slow <= 4) {
          stableSince ||= now;
          if (now - stableSince >= 2500) half = false;
        } else stableSince = 0;
        slow = samples = 0;
      }
      if ((half || prism) && now + .75 < due) { schedule(); return; }
      const step = 1000 / 60;
      due = prism && due && now < due + step ? due + step : now + step;
      const dt = last ? min(.075, (now - last) / 1000) : 0;
      last = now;
      if (running) {
        // Сцены используют один анализатор и один таймер.
        const level = clamp(.46 * Viz.bass + .34 * Viz.beat + .2 * Viz.level);
        pulse += (level - pulse) * (1 - Math.exp(-dt * (level > pulse ? 13 : 4)));
        const follow = 1 - Math.exp(-dt * 14);
        mid += (clamp(Viz.spectrumBand(300, 2000) * 1.6) - mid) * follow;
        high += (clamp(Viz.spectrumBand(4200, 10000) * 2.5) - high) * follow;
        t += dt * (.85 + .48 * pulse);
      }
      if (!prism && !rect.mix) nova.advance(dt,pulse,mid,high,selected.effect,running);
      if (running) draw();
      else if (!prism && !rect.mix) nova.idleFace(selected.effect);
      schedule();
    }
    function sync() {
      const allowed = active();
      const next = allowed && Boolean(Player.current && Player.playing && !Player.waitingForNetwork);
      if (running === next && (allowed || !frame)) return;
      running = next;
      scene.classList.toggle('nh-live', running);
      if (running) {
        last = due = callbackAt = stableSince = slow = samples = 0;
        half = false;
        Viz.audioConsumers.add(canvas);
        if (!prism && !isMix()) nova.burst();
        schedule();
      } else {
        Viz.audioConsumers.delete(canvas);
        cancelAnimationFrame(frame);
        frame = last = due = pulse = mid = high = 0;
        nova.reset();
        if (!signal.aborted) draw();
      }
    }
    function resize() {
      if(tape()){rect=null;sync();return}
      const { clientWidth: width, clientHeight: height } = canvas;
      if (!width || !height) { rect = null; sync(); return; }
      const dpr = min(devicePixelRatio || 1, 1.35, 1700 / width);
      if (prism) {
        rect = {};
        prism.resize(Math.round(width * dpr), Math.round(height * dpr));
        draw();
        sync();
        return;
      }
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      if (isMix()) {
        const art = front.getBoundingClientRect(), bounds = canvas.getBoundingClientRect();
        if (!art.width || !bounds.width || !bounds.height) { rect = null; sync(); return; }
        const sx = canvas.width / bounds.width, sy = canvas.height / bounds.height;
        const controls = scene.querySelector('.nh-actions').getBoundingClientRect();
        const edge = (controls.right + 8 - art.left) * 2172 / art.width;
        rect = { mix: { edge, x: (art.left - bounds.left)*sx, y: (art.top - bounds.top)*sy,
          w: art.width*sx, h: art.height*sy } };
      } else {
        rect = {};
        nova.resize(canvas);
      }
      draw();
      sync();
    }
    function apply() {
      const next = theme(pills.querySelector('[aria-pressed=true]')?.dataset.val || 'any');
      if (selected.effect === next.effect) return;
      selected = next;
      if (!prism && !isMix()) {
        scene.dataset.atmosphere = next.effect;
        if (active()) {
          front.getAnimations().forEach(a => a.cancel());
          // Короткий переход мягким светом, без загрузки нового изображения.
          front.animate([{opacity:.45},{opacity:1}],{duration:480,easing:'ease-out'});
          if (running) nova.burst();
        }
      }
      draw();
    }
    function clock() {
      clearTimeout(timer);
      if (signal.aborted || document.hidden) return;
      updateGreeting();
      apply();
      const next = new Date();
      next.setHours(next.getHours() + 1, 0, 0, 0);
      timer = setTimeout(clock, max(1000, +next - Date.now() + 100));
    }

    function syncBackdrop() {
      scene.dataset.atmosphere = isMix() ? 'mix' : selected.effect;
      scene.classList.toggle('nh-video-on', !!prism);
      video.setAttribute('aria-pressed', String(!!prism));
      video.title = prism ? 'Выключить «Изнанку обложки»' : 'Включить «Изнанку обложки»';
      NovaStudio.home(scene,tape(),signal);
      const label = prism ? 'Вернуть выбранный фон' : tape() ? 'Сменить фон на диджей-сет'
        : isMix() ? 'Сменить фон на Нову' : 'Сменить фон на кассету';
      backdrop.title = label;
      backdrop.setAttribute('aria-label', label);
    }
    function unavailable() {
      if (signal.aborted) return;
      setVideo(false);
      toast('Не удалось отобразить «Изнанку обложки». Возвращён обычный фон.', { error:true });
    }
    function setVideo(on, save = true) {
      nova.reset();
      near = false;
      if (!running) { cancelAnimationFrame(frame); frame = last = due = 0; }
      if (on && !prism) {
        try {
          prism = HomePrism.create(scene, draw, unavailable);
          prism.track();
        } catch { unavailable(); return; }
      } else if (!on && prism) {
        prism.dispose();
        prism = null;
      }
      syncBackdrop();
      resize();
      if (save) Custom.set({ homePrism: !!prism });
    }
    if (Custom.s.homePrism === true) setVideo(true, false);
    else syncBackdrop();
    video.addEventListener('click', () => setVideo(!prism), { signal });
    backdrop.addEventListener('click', () => {
      if (prism) { setVideo(false); return; }
      front.getAnimations().forEach(a=>a.cancel());
      nova.reset();
      if (!running) { cancelAnimationFrame(frame); frame = last = due = 0; }
      near=false;
      scene.dataset.stage = tape()?'mix':isMix()?'nova':'tape';
      syncBackdrop();
      resize();
      Custom.set({ homeBackdrop: scene.dataset.stage });
    }, { signal });

    // Подмигивание доступно и на паузе. Цикл останавливается на открытом глазе.
    scene.addEventListener('pointermove', event => {
      if (prism || isMix() || !active() || event.pointerType==='touch') return;
      const box=scene.getBoundingClientRect();
      const x=(event.clientX-box.left)/box.width, y=(event.clientY-box.top)/box.height;
      nova.point(x*2-1,y*2-1);
      const over=x>.645 && x<.87 && y>.12 && y<.67 && !event.target.closest('button');
      if (over && !near) {
        if (!frame) last = due = 0;
        nova.smile();
        schedule();
      }
      near=over;
    },{signal,passive:true});
    scene.addEventListener('pointerleave',()=>{near=false; nova.point(0,0);},{signal});
    const intersection = new IntersectionObserver(entries => {
      visible = entries.at(-1).isIntersecting;
      sync();
    }, { root: document.getElementById('scroller') });
    const dimensions = new ResizeObserver(resize);
    const classes = new MutationObserver(sync);
    const moods = new MutationObserver(apply);
    dimensions.observe(scene);
    dimensions.observe(scene.querySelector('.nh-actions'));
    intersection.observe(scene);
    classes.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    moods.observe(pills, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
    motion.addEventListener('change', sync, { signal });
    document.addEventListener('visibilitychange', () => { sync(); clock(); }, { signal });
    for (const event of ['state','track','loading']) Player.events.addEventListener(event, sync, { signal });
    Player.events.addEventListener('track', () => {
      if (prism) prism.track();
      else if (running && !isMix()) nova.burst();
    }, {signal});
    Player.audio.addEventListener('seeked', () => { if (prism && !running) draw(); }, { signal });
    clock();
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      dimensions.disconnect();
      classes.disconnect();
      intersection.disconnect();
      moods.disconnect();
      prism?.dispose();
      prism = null;
      sync();
    }, { once: true });
  }
  return { theme, mount };
})();
