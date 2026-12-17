'use strict';
/* Полноэкранный плеер: 3D-карусель очереди, наклон карточек за курсором, режимы текста и визуализатора */
(function () {
  const root = document.getElementById('nowPlaying');
  const shell = document.getElementById('app');
  // Та же клавиатурная навигация, что в других диалогах. Не меняем inert
  // у тысяч элементов медиатеки во время пролёта полноэкранной панели.
  trapFocus(root);
  const flow = document.getElementById('npFlow');
  const items = new Map(); // индекс в очереди → элемент
  const RANGE = 3;
  const RING_RANGE = 4;
  // Классическая Cover Flow остаётся отдельной геометрией.
  const X = [0, 0.98, 1.66, 2.2, 2.6];
  const SC = [1, 0.7, 0.54, 0.44, 0.38];
  const RY = [0, 40, 50, 56, 60];
  const Z = [0, -140, -260, -360, -420];
  const OP = [1, 1, 0.75, 0.35, 0];

  let scene = null;
  // При переходах между вкладками оставляем один очищенный холст. Сама сцена,
  // обработчики, видео и анализ звука отключаются при каждом уходе с вкладки.
  let sceneCanvas = null;
  // Плеер считается закрытым сразу после close(): уход только доигрывается.
  let openState = false;
  const layout = { classic: false, width: 0, size: 0 };

  function ringRadius(size) {
    return Math.max(size * 0.5, Math.min(size * 1.72, layout.width / 2 - size * 0.34));
  }

  // Индексы замыкаются только там, где это разрешено режимом очереди.
  function ringOffset(i) {
    const n = Player.queue.length;
    const off = i - Player.index;
    if (!n || layout.classic || !(Player.endless || Player.repeat === 'all')) return off;
    const wrapped = ((off % n) + n) % n;
    return wrapped > n / 2 ? wrapped - n : wrapped;
  }

  function base(off, size, el) {
    if (!layout.classic) {
      const a = Math.abs(off);
      const sign = Math.sign(off);
      const depth = off === 0 ? 1 : Math.max(0.1, 1 - a * 0.24);
      const scale = off === 0 ? 1 : 0.2 + 0.42 * depth;
      // Спутники расходятся от края центральной карточки на равный зазор и гаснут:
      // дальние не возвращаются за неё и не слипаются между собой.
      const halfOf = (i) => (0.2 + 0.42 * Math.max(0.1, 1 - i * 0.24)) * size / 2;
      let halves = 0;
      for (let i = 1; i <= 3; i++) halves += halfOf(i) * 2;
      // Зазор подстраивается под ширину окна: в узком окне он сжимается, чтобы крайние карточки не обрезались.
      const available = layout.width / 2 - size * 0.04;
      const gap = Math.max(size * 0.03, Math.min(size * 0.09, (available - size / 2 - halves) / 3));
      const last = Math.min(a, 4);
      let edge = size / 2;
      let center = 0;
      for (let i = 1; i <= last; i++) {
        const half = halfOf(i);
        edge += gap + half;
        if (i === last) { center = edge; break; }
        edge += half;
      }
      const y = -a * 0.04 * size;
      const z = -a * 0.16 * size;
      // Перспектива сжимает дальние карточки к центру — компенсируем, чтобы зазоры оставались равными.
      const x = sign * center * (1 + Math.abs(z) / 1600);
      const turn = -sign * Math.min(1, a / 3);
      // Наклоняем только обложку: подпись остаётся ровной и строго по её центру.
      el.style.setProperty('--satellite-tilt', `${(turn * 3).toFixed(2)}deg`);
      el.style.setProperty('--satellite-scale', scale.toFixed(3));
      el.style.setProperty('--orbit-ry', `${(turn * 24).toFixed(2)}deg`);
      // Карточка остаётся плотной: затемняем обложку, а не саму карточку — иначе сквозь неё видна линия кольца.
      el.style.setProperty('--dim', (off === 0 ? 0 : Math.min(0.5, 0.14 + a * 0.12)).toFixed(2));
      el.style.zIndex = String(100 + Math.round(depth * 100));
      return {
        t: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) scale(${scale.toFixed(3)})`,
        o: a >= 4 ? 0 : 1, ry: 0, labelScale: 1 / scale,
      };
    }
    const a = Math.min(4, Math.abs(off));
    const s = Math.sign(off);
    const ry = RY[a] * s;
    el.style.removeProperty('--satellite-tilt');
    el.style.removeProperty('--satellite-scale');
    el.style.removeProperty('--orbit-ry');
    el.style.removeProperty('z-index');
    return { t: `translateX(${(X[a] * s * size).toFixed(1)}px) translateZ(${Z[a]}px) rotateY(${ry}deg) scale(${SC[a]})`, o: OP[a], ry, labelScale: 1 };
  }

  // ---------- Наведение: двигается только содержимое, «рамка» карточки стоит на месте ----------
  function hoverPose(el) {
    const card = el._card || el.firstChild;
    const hovered = el.classList.contains('hover');
    if (!hovered && !el._hoverStyled) return;
    if (!hovered) {
      for (const p of ['--hry', '--hz', '--hs']) card.style.removeProperty(p);
      el._hoverStyled = false;
      return;
    }
    el._hoverStyled = true;
    if (el.classList.contains('side')) {
      const orbital = !layout.classic;
      // Спутник лишь слегка приближается: старое разворачивание ломало орбитальный силуэт.
      card.style.setProperty('--hry', orbital ? '0deg' : (-parseFloat(el.dataset.bry || 0) * 0.78).toFixed(1) + 'deg');
      card.style.setProperty('--hz', orbital ? '46px' : '90px');
      card.style.setProperty('--hs', orbital ? '1.12' : '1.06');
    } else {
      card.style.removeProperty('--hry');
      card.style.setProperty('--hz', '36px');
      card.style.setProperty('--hs', '1.025');
    }
  }

  // Ближние карточки кольца показываются крупно, дальние — втрое меньше:
  // 600px во всех слотах давали около 19 МБ декодированной памяти.
  function coverSize(i) {
    const a = Math.abs(ringOffset(i));
    return a <= 1 ? 600 : a === 2 ? 320 : 200;
  }

  function build(i, t) {
    const el = document.createElement('div');
    el.className = 'cf-item';
    el.dataset.qi = i;
    el.dataset.tid = t.id;
    el.dataset.title = t.title;
    el.dataset.artists = artistsText(t.artists);
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    const size = coverSize(i);
    el.dataset.size = String(size);
    el.innerHTML = `<div class="cf-card"><div class="cf-tilt"><div class="cf-art">
        <img src="${esc(cover(t, size))}" alt="" draggable="false" decoding="async">
        <div class="cf-dim"></div><div class="cf-shine"></div>
        </div></div><div class="cf-label"><span class="tag"></span><span class="ttl">${esc(t.title)}</span><small>${esc(artistsText(t.artists))}</small><span class="go">${icon('play')}</span></div></div>`;
    el._card = el.firstChild;
    el._tag = el.querySelector('.tag');
    const tilt = el._card.firstChild;
    el._tilt = tilt;
    const card = el._card;
    let raf = 0;
    let last = null;
    const applyTilt = () => {
      raf = 0;
      if (!last || !el.classList.contains('hover')) return;
      const r = el.getBoundingClientRect();
      const current = el.classList.contains('cur');
      const px = Math.max(-0.5, Math.min(0.5, (last.clientX - r.left) / r.width - 0.5));
      const py = Math.max(-0.5, Math.min(0.5, (last.clientY - r.top) / r.height - 0.5));
      tilt.style.setProperty('--ry', (px * (current ? 10 : 16)).toFixed(2) + 'deg');
      tilt.style.setProperty('--rx', (-py * (current ? 8 : 12)).toFixed(2) + 'deg');
      tilt.style.setProperty('--sx', ((px + 0.5) * 100).toFixed(1) + '%');
      tilt.style.setProperty('--sy', ((py + 0.5) * 100).toFixed(1) + '%');
      tilt.style.setProperty('--px', (-px * (current ? 20 : 14)).toFixed(1) + 'px');
      tilt.style.setProperty('--py', (-py * (current ? 20 : 14)).toFixed(1) + 'px');
      if (current) {
        card.style.setProperty('--mx', (px * 8).toFixed(1) + 'px');
        card.style.setProperty('--my', (py * 6).toFixed(1) + 'px');
      }
    };
    el.addEventListener('pointerenter', () => {
      el.classList.add('hover');
      if (el.classList.contains('cur')) el.style.setProperty('--art-scale', '1.06');
      flow.classList.toggle('flow-hover', el.classList.contains('side'));
      hoverPose(el);
    });
    el.addEventListener('pointermove', (e) => {
      last = e;
      if (!raf) raf = requestAnimationFrame(applyTilt);
    });
    el.addEventListener('pointerleave', () => {
      el.classList.remove('hover');
      el.style.removeProperty('--art-scale');
      if (!flow.querySelector('.cf-item.hover')) flow.classList.remove('flow-hover');
      hoverPose(el);
      for (const p of ['--rx', '--ry', '--px', '--py']) tilt.style.removeProperty(p);
      for (const p of ['--mx', '--my']) card.style.removeProperty(p);
    });
    el.addEventListener('click', () => {
      const qi = +el.dataset.qi;
      if (qi === Player.index) Player.toggle();
      else Player.playAt(qi);
    });
    return el;
  }

  function place(el, offOverride, force = false) {
    const size = layout.size || el.offsetWidth || flow.clientHeight;
    const off = offOverride != null ? offOverride : ringOffset(+el.dataset.qi);
    const current = +el.dataset.qi === Player.index;
    const action = current ? (Player.playing ? 'Пауза' : 'Играть') : 'Слушать';
    const label = `${action}: ${[el.dataset.title, el.dataset.artists].filter(Boolean).join(' — ')}`;
    if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
    const poseKey = `${off}|${size}|${layout.width}|${layout.classic ? 1 : 0}`;
    if (!force && el._poseKey === poseKey) return;
    el._poseKey = poseKey;
    const { t, o, ry, labelScale } = base(off, size, el);
    el.style.transform = t;
    el.style.opacity = o;
    el.tabIndex = o > 0.02 ? 0 : -1;
    el.setAttribute('aria-hidden', String(o <= 0.02));
    el.style.setProperty('--label-scale', labelScale.toFixed(3));
    el.dataset.bry = ry;
    el.dataset.ringOff = off;
    el.classList.toggle('cur', off === 0);
    el.classList.toggle('side', off !== 0);
    el.classList.toggle('far', Math.abs(off) >= 2);
    const text = off === 0 ? '' : off > 0 ? (off === 1 ? 'Далее' : `Через ${off}`) : off === -1 ? 'Ранее' : `${-off} назад`;
    if (el._tag && el._tag.textContent !== text) el._tag.textContent = text;
    hoverPose(el);
  }

  function render() {
    if (root.classList.contains('hidden')) return;
    const q = Player.queue;
    const idx = Player.index;
    if (document.body.classList.contains('design-liquid')) {
      // Liquid Glass не создаёт скрытую карусель: меняются только реальные данные трека и очереди.
      for (const el of items.values()) el.remove();
      items.clear();
      const count = document.getElementById('npQueueCount');
      const source = document.getElementById('npSource');
      const text = q.length ? `∞ ${tracksWord(q.length)}` : '';
      const label = Player.endless ? 'Очередь подгружается автоматически' : 'Треков в текущей очереди';
      const title = Player.source?.title ? `Сейчас играет · ${Player.source.title}` : 'Сейчас играет';
      if (count.textContent !== text) count.textContent = text;
      if (count.title !== label) count.title = label;
      if (source.textContent !== title) source.textContent = title;
      return;
    }
    const classic = document.body.classList.contains('design-classic');
    layout.classic = classic;
    layout.width = flow.clientWidth;
    layout.size = items.values().next().value?.offsetWidth || 0;
    const range = classic ? RANGE : RING_RANGE;
    const wrap = !classic && q.length > 1 && (Player.endless || Player.repeat === 'all');
    const want = new Set();
    if (idx >= 0 && idx < q.length) {
      for (let off = -range; off <= range; off++) {
        let i = idx + off;
        if (wrap) i = ((i % q.length) + q.length) % q.length;
        if (i >= 0 && i < q.length && Math.abs(ringOffset(i)) <= range) want.add(i);
      }
    }
    for (const [i, el] of items) {
      if (!want.has(i) || !q[i] || el.dataset.tid !== String(q[i].id)) {
        items.delete(i);
        el.style.pointerEvents = 'none';
        el.tabIndex = -1;
        el.setAttribute('aria-hidden', 'true');
        const previous = +el.dataset.ringOff || ringOffset(i) || 1;
        place(el, classic ? (previous > 0 ? 4 : -4) : Math.sign(previous) * (RING_RANGE + 1));
        el.classList.add('recycling');
        el.style.opacity = 0;
        setTimeout(() => el.remove(), 800);
      }
    }
    const added = [];
    for (const i of want) {
      let el = items.get(i);
      if (!el) {
        el = build(i, q[i]);
        flow.appendChild(el);
        items.set(i, el);
        layout.size ||= el.offsetWidth;
        const off = ringOffset(i);
        if (classic) place(el, off >= 0 ? Math.min(4, off + 1) : Math.max(-4, off - 1));
        else {
          place(el, Math.abs(off) >= RING_RANGE - 1 ? Math.sign(off) * (RING_RANGE + 1) : off);
          if (Math.abs(off) >= RING_RANGE - 1) el.classList.add('materializing');
        }
        el.style.opacity = 0;
        added.push(el);
      } else {
        place(el);
        // Карточка подъехала к центру или уехала от него — обложка нужного размера
        const size = coverSize(i);
        if (el.dataset.size !== String(size)) {
          const img = el.querySelector('img');
          if (img) img.src = cover(q[i], size);
          el.dataset.size = String(size);
        }
      }
    }
    if (!classic && layout.size) flow.style.setProperty('--ring-width', `${(ringRadius(layout.size) * 2).toFixed(1)}px`);
    if (added.length) flow.getBoundingClientRect(); // один расчёт раскладки для всей новой группы
    for (const el of added) {
      place(el, undefined, true);
      setTimeout(() => el.classList.remove('materializing'), 800);
    }
    const count = document.getElementById('npQueueCount');
    const countText = q.length ? `∞ ${tracksWord(q.length)}` : '';
    if (count.textContent !== countText) count.textContent = countText;
    const countTitle = Player.endless ? 'Очередь подгружается автоматически' : 'Треков в текущей очереди';
    if (count.title !== countTitle) count.title = countTitle;
    const src = Player.source?.title;
    const sourceEl = document.getElementById('npSource');
    const sourceText = src ? `Сейчас играет · ${src}` : 'Сейчас играет';
    if (sourceEl.textContent !== sourceText) sourceEl.textContent = sourceText;
  }

  /** Центр и радиус текущей обложки (для кольца и ауры визуализатора). */
  function coverCenter(canvas) {
    const liquidCover = document.body.classList.contains('design-liquid') ? document.getElementById('liquidCoverLens') : null;
    const cur = liquidCover || flow.querySelector('.cf-item.cur .cf-tilt');
    const c = canvas.getBoundingClientRect();
    if (!cur) return { x: c.width / 2, y: c.height / 2, r: Math.min(c.width, c.height) * 0.18 };
    const e = cur.getBoundingClientRect();
    return { x: e.left + e.width / 2 - c.left, y: e.top + e.height / 2 - c.top, r: e.width / 2 };
  }

  // ---------- Мини-эквалайзер (всплывает над кнопкой «Эквалайзер») ----------
  const eqBox = document.getElementById('npEq');
  const eqBtn = document.getElementById('npEqBtn');
  let eqBuilt = false;
  function eqBuild() {
    const E = Views.eq;
    eqBox.innerHTML = `<div class="ne-head"><b>Эквалайзер</b><span class="ne-state"></span><button class="icon-btn" data-ne="close" title="Закрыть" aria-label="Закрыть эквалайзер">${icon('close')}</button></div>
      <div class="ne-row">Обработка звука<button class="switch" data-ne="on" role="switch" aria-label="Включить эквалайзер" aria-checked="false" title="Включить / выключить"></button></div>
      <button class="ne-choice" data-ne="choices" aria-expanded="false" aria-controls="npPresets"><span></span>${icon('chevronDown')}</button>
      <div class="ne-bands">${AudioFX.FREQS.map((f, i) => E.slider(i, AudioFX.LABELS[i])).join('')}</div>
      <div class="ne-presets" id="npPresets" data-ne="presets" hidden></div>
      <div class="ne-opt ne-row">Компрессор<button class="switch" data-ne="comp" role="switch" aria-label="Компрессор" aria-checked="false"></button></div>
      <div class="ne-foot">
        <button class="chip" data-ne="reset" title="Все полосы на 0 дБ">${icon('refresh')}Сброс</button>
        <button class="chip" data-ne="full" title="Открыть полный эквалайзер">Подробнее${icon('chevronRight')}</button></div>`;
    E.bind(eqBox.querySelector('.ne-bands'));
    const presets = eqBox.querySelector('.ne-presets');
    const choices = eqBox.querySelector('.ne-choice');
    const setChoices = (show) => {
      presets.hidden = !show;
      eqBox.querySelector('.ne-bands').hidden = show;
      choices.setAttribute('aria-expanded',String(show));
      if (show) {
        const preset = presets.querySelector('.on') || presets.firstElementChild;
        preset?.focus({preventScroll:true});
        preset?.scrollIntoView({block:'nearest'});
      } else choices.focus({preventScroll:true});
    };
    eqBox.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !presets.hidden) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setChoices(false);
      }
    });
    // Колесо и тачпад остаются внутри сетки пресетов.
    presets.addEventListener('wheel', (e) => {
      e.preventDefault();
      const vertical = getComputedStyle(presets).overflowY !== 'hidden';
      if (vertical) presets.scrollTop += e.deltaY;
      else presets.scrollLeft += e.deltaY + e.deltaX;
    }, { passive: false });
    eqBox.addEventListener('click', (e) => {
      const p = e.target.closest('[data-eqp]');
      if (p) {
        if (AudioFX.eq.locked) return;
        AudioFX.setPreset(p.dataset.eqp,true);
        setChoices(false);
        return;
      }
      const b = e.target.closest('[data-ne]');
      if (!b) return;
      const k = b.dataset.ne;
      if (AudioFX.eq.locked && (k === 'comp' || k === 'reset')) return;
      if (k === 'close') return NP.closeEq();
      if (k === 'choices') return setChoices(presets.hidden);
      if (k === 'on') AudioFX.setEnabled(!AudioFX.eq.enabled);
      else if (k === 'comp') {
        AudioFX.setCompressor(!AudioFX.eq.compressor,true);
      } else if (k === 'reset') AudioFX.reset();
      else if (k === 'full') {
        NP.close();
        App.navigate('equalizer');
      }
    });
    eqBuilt = true;
  }
  let lastPreset = null;
  function eqSync() {
    if (!eqBuilt || eqBox.classList.contains('hidden')) return;
    const e = AudioFX.eq;
    eqBox.classList.toggle('off', !e.enabled);
    const enabled = eqBox.querySelector('[data-ne="on"]');
    const compressor = eqBox.querySelector('[data-ne="comp"]');
    enabled.classList.toggle('on', e.enabled);
    enabled.setAttribute('aria-checked', String(e.enabled));
    compressor.classList.toggle('on', e.compressor);
    compressor.setAttribute('aria-checked', String(e.compressor));
    eqBox.querySelector('.ne-state').textContent = e.locked ? 'Заблокирован' : '';
    const choice = eqBox.querySelector('.ne-choice');
    choice.disabled = !!e.locked;
    choice.firstElementChild.textContent = AudioFX.presetName();
    choice.title = 'Пресет · ' + AudioFX.presetName();
    if (e.locked) {
      choice.setAttribute('aria-expanded','false');
      eqBox.querySelector('.ne-presets').hidden = true;
      eqBox.querySelector('.ne-bands').hidden = false;
    }
    Views.eq.paint(eqBox, '');
    // ряд пресетов перерисовываем только при смене пресета — иначе сбрасывается прокрутка
    const signature = JSON.stringify([e.preset, e.user?.map(p => [p.id,p.name])]);
    if (lastPreset !== signature) {
      lastPreset = signature;
      const row = eqBox.querySelector('.ne-presets');
      const x = row.scrollLeft;
      row.innerHTML = Views.eq.presets();
      row.scrollLeft = x;
    }
    for (const b of eqBox.querySelectorAll('[data-eqp],[data-ne="comp"],[data-ne="reset"]')) b.disabled = !!e.locked;
    eqBox.querySelector('.ne-bands').inert = !!e.locked;
  }
  /** Точка роста эквалайзера — реальная кнопка, из которой он вырос. */
  function eqOrigin() {
    const btn = eqBtn.getBoundingClientRect();
    if (!btn.width) return;
    // Гасим только анимацию появления и меряем панель в её обычном виде:
    // точка роста — это точка внутри самой панели, а не её плановое смещение.
    const prevAnimation = eqBox.style.animation;
    eqBox.style.animation = 'none';
    const box = eqBox.getBoundingClientRect();
    eqBox.style.animation = prevAnimation;
    const width = eqBox.offsetWidth;
    if (!box.width || !width) return;
    // Если панель лежит в масштабированном контейнере, координаты приводим к её системе.
    const scale = box.width / width || 1;
    const cx = (btn.left + btn.width / 2 - box.left) / scale;
    const cy = (btn.top + btn.height / 2 - box.top) / scale;
    eqBox.style.transformOrigin = `${cx.toFixed(1)}px ${cy.toFixed(1)}px`;
  }
  // Тему и положение панели задаёт правило по ID, а у «призрака» ID нет:
  // переносим вычисленные стили оригинала, чтобы призрак остался на месте.
  const EQ_GHOST_STYLE = [
    'position', 'left', 'right', 'top', 'bottom',
    'max-width', 'max-height', 'min-width', 'min-height',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'box-sizing', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
    'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
    'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
    'border-radius', 'background-color', 'background-image', 'background-size', 'background-position',
    'box-shadow', 'color', 'font-family', 'font-size', 'font-weight', 'letter-spacing', 'line-height',
    'opacity', 'visibility', 'display', 'overflow-x', 'overflow-y', 'z-index',
    'transform', 'transform-origin', 'translate', 'scale', 'rotate',
    '-webkit-backdrop-filter', 'backdrop-filter', 'scrollbar-width',
  ];
  function eqGhostPaint(from, to) {
    const cs = getComputedStyle(from);
    for (const p of EQ_GHOST_STYLE) {
      const v = cs.getPropertyValue(p);
      if (v) to.style.setProperty(p, v);
    }
  }
  window.addEventListener('zg:eq', eqSync);
  // клик мимо панели закрывает её
  document.addEventListener('pointerdown', (e) => {
    if (!eqBox.classList.contains('hidden') && !e.target.closest('.np-eq-wrap')) NP.closeEq();
  }, true);

  let openTimer = 0;
  let closeTimer = 0;
  let eqFocus = null;
  let eqTrigger = null;
  let playerTrigger = null;
  eqBtn.setAttribute('aria-controls', 'npEq');
  eqBtn.setAttribute('aria-expanded', 'false');
  const NP = {
    get eqOpen() {
      return !eqBox.classList.contains('hidden');
    },
    toggleEq() {
      if (this.eqOpen) return this.closeEq();
      eqTrigger = document.activeElement;
      // Убираем «призрак» от предыдущего закрытия — панель не должна двоиться.
      for (const ghost of eqBox.parentElement.querySelectorAll('.np-eq.eq-out')) ghost.remove();
      if (!eqBuilt) eqBuild();
      lastPreset = null;
      eqBox.querySelector('.ne-choice').setAttribute('aria-expanded','false');
      eqBox.querySelector('.ne-presets').hidden = true;
      eqBox.querySelector('.ne-bands').hidden = false;
      eqBox.classList.remove('hidden');
      eqBtn.classList.add('on');
      eqBtn.setAttribute('aria-expanded', 'true');
      // Сначала наполняем панель: её высота меняется, и точку роста считаем от готовой раскладки.
      eqSync();
      eqOrigin();
      if (!eqFocus) eqFocus = trapFocus(eqBox, { initial: '[data-ne="on"]', onEscape: () => this.closeEq() });
      eqFocus.focus();
      eqBox.scrollTop = 0;
    },
    closeEq(restoreFocus = true) {
      const wasOpen = this.eqOpen;
      if (wasOpen) {
        // Панель закрывается сразу: оригинал уходит из документа, призрак доигрывает выход.
        const ghost = eqBox.cloneNode(true);
        ghost.classList.remove('hidden');
        ghost.classList.add('eq-out');
        ghost.removeAttribute('id');
        ghost.querySelector('#npPresets')?.removeAttribute('id');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.inert = true;
        // Вид и положение переносим с оригинала: тема задаёт панель правилом по ID.
        eqGhostPaint(eqBox, ghost);
        ghost.style.pointerEvents = 'none';
        eqBox.parentNode.insertBefore(ghost, eqBox.nextSibling);
        setTimeout(() => ghost.remove(), 200);
      }
      eqBox.classList.add('hidden');
      eqBtn.classList.remove('on');
      eqBtn.setAttribute('aria-expanded', 'false');
      if (wasOpen && restoreFocus && eqTrigger?.isConnected) eqTrigger.focus({ preventScroll: true });
      eqTrigger = null;
    },
    get isOpen() {
      return openState;
    },
    lyricsOn: localStorage.getItem('zg.npLyrics') === '1',
    /* У режима клипа свой выбор текста: поездка в клип не стирает общий и наоборот. */
    clipLyrics: localStorage.getItem('zg.npClipLyrics') === '1',
    vizOn: localStorage.getItem('zg.npViz') === '1',
    open() {
      if (openState) return;
      clearTimeout(closeTimer);
      playerTrigger = document.activeElement.closest?.('[data-act="nowplaying"]');
      document.body.classList.add('np-moving');
      const liquidClip = document.body.classList.contains('design-liquid') && root.classList.contains('liquid-cinema');
      if (this.lyricsOn && this.vizOn && !liquidClip) this.vizOn = false;
      root.classList.remove('hidden', 'closing');
      root.inert = false;
      root.classList.add('np-enter');
      openState = true;
      if (!root.contains(document.activeElement)) root.querySelector(".np-close")?.focus({ preventScroll: true });
      root.classList.toggle('lyrics-on', this.lyricsOn);
      root.classList.toggle('viz-on', this.vizOn);
      this._buttons();
      render();
      if (this.vizOn) this._mountScene();
      // Не пересоздаём разметку и слои приложения под непрозрачным плеером.
      const shown = () => {
        if (!this.isOpen) return;
        document.body.classList.add('np-open');
        shell.setAttribute('aria-hidden','true');
        document.body.classList.remove('np-moving');
        root.classList.remove('np-enter');
      };
      window.LiquidPlayer?.syncQueue();
      if (!window.LiquidPlayer?.onOpen?.(shown)) openTimer = setTimeout(shown, 520);
    },
    close() {
      if (!openState) return;
      const returnFocus = (root.contains(document.activeElement) || document.activeElement === document.body) ? playerTrigger || document.querySelector('.pl-cover') : null;
      playerTrigger = null;
      this.closeEq(false);
      if (window.ClipOffer) ClipOffer.hide();
      clearTimeout(openTimer);
      document.body.classList.add('np-moving');
      document.body.classList.remove('np-open');
      shell.removeAttribute('aria-hidden');
      // Плеер закрыт: с этого момента его не считают открытым, уход только доигрывается.
      openState = false;
      root.classList.remove('np-enter');
      root.classList.add('closing');
      root.inert = true;
      const hidden = () => {
        // Видео и все элементы сцены остаются на месте до последнего видимого кадра.
        if (this.isOpen || !root.classList.contains('closing')) return;
        root.classList.add('hidden');
        root.classList.remove('closing');
        document.body.classList.remove('np-moving');
        this._unmountScene();
        for (const el of items.values()) el.remove();
        items.clear();
        // За время анимации пользователь мог уже перейти в поиск или другой раздел.
        if (returnFocus?.isConnected && (document.activeElement === document.body || root.contains(document.activeElement))) {
          returnFocus.focus({ preventScroll: true });
        }
      };
      if (!window.LiquidPlayer?.onClose?.(hidden)) closeTimer = setTimeout(hidden, 200);
    },
    toggleLyrics() {
      const next = !this.lyricsOn;
      const liquid = document.body.classList.contains('design-liquid') && window.LiquidPlayer;
      if (liquid && !root.classList.contains('liquid-cinema')) {
        liquid.setMode(next ? 'lyrics' : 'cover', true);
        return this.lyricsOn;
      }
      if (!liquid && next && this.vizOn) this.toggleViz();
      return this.setLyrics(next);
    },
    /** Применяет состояние текста без переключения: вход в клип и выход из него. */
    setLyrics(on, persist = true) {
      const next = Boolean(on);
      if (next === this.lyricsOn) return next;
      this.lyricsOn = next;
      const liquidClip = document.body.classList.contains('design-liquid') && root.classList.contains('liquid-cinema');
      if (persist) {
        if (liquidClip) { this.clipLyrics = next; localStorage.setItem('zg.npClipLyrics', next ? '1' : '0'); }
        else localStorage.setItem('zg.npLyrics', next ? '1' : '0');
      }
      root.classList.toggle('lyrics-on', next);
      this._buttons();
      this._relayout();
      return next;
    },
    toggleViz() {
      this.vizOn = !this.vizOn;
      const liquidClip = document.body.classList.contains('design-liquid') && root.classList.contains('liquid-cinema');
      if (this.vizOn && this.lyricsOn && !liquidClip) {
        this.lyricsOn = false;
        localStorage.setItem('zg.npLyrics', '0');
        root.classList.remove('lyrics-on');
      }
      localStorage.setItem('zg.npViz', this.vizOn ? '1' : '0');
      root.classList.toggle('viz-on', this.vizOn);
      this._buttons();
      this.vizOn ? this._mountScene() : this._unmountScene();
      this._relayout();
      return this.vizOn;
    },
    _buttons() {
      const lyricsButton = document.getElementById('npLyricsBtn');
      lyricsButton.classList.toggle('on', this.lyricsOn);
      lyricsButton.setAttribute('aria-pressed', String(this.lyricsOn));
      document.getElementById('npVizBtn').classList.toggle('on', this.vizOn);
    },
    _relayout() {
      // размер обложек меняется плавно — пересчитываем положение по ходу анимации
      render();
      if (document.body.classList.contains('design-liquid')) return;
      setTimeout(render, 330);
      setTimeout(render, 650);
    },
    _mountScene() {
      if (scene || !this.isOpen) return;
      sceneCanvas ||= document.createElement('canvas');
      scene = VizScene.mount({ layer: document.getElementById('npScene'), host: root, kind: 'np', centerFn: coverCenter, canvas: sceneCanvas });
    },
    _unmountScene() {
      if (scene) scene.destroy();
      if (!this.isOpen) sceneCanvas = null;
      scene = null;
    },
    openSceneSettings() {
      if (!this.vizOn) this.toggleViz();
      requestAnimationFrame(() => root.querySelector('.vz-gear')?.click());
    },
    trackChanged(t) {
      if (scene) scene.setTrack(t);
    },
    render,
  };
  const debouncedRender = debounce(render, 80);
  let resizeRaf = 0;
  let lastResizeRender = 0;
  window.addEventListener('resize', () => {
    if (!NP.isOpen) return;
    if (!window.ZgResize?.active) { debouncedRender(); return; }
    const now = performance.now();
    if (resizeRaf || now - lastResizeRender < 32) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      lastResizeRender = performance.now();
      render();
    });
  }, { passive: true });
  window.addEventListener('zg:window-resizing', (event) => {
    if (event.detail?.active || !NP.isOpen) return;
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = 0;
    render();
  });
  Player.on('modes', () => { if (NP.isOpen) render(); });
  Player.on('state', () => { if (NP.isOpen) render(); });
  window.NP = NP;
})();
