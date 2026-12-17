import { RhythmChart, DIFFICULTIES, HIT_WINDOWS } from './rhythm-chart.js';
import { createNoteRenderer, drawPulseReceptor } from './pulse-notes.js';
import { PulseCalibration } from './pulse-calibration.js';

const LANE_SETS = {
  4: { names: ['D', 'F', 'J', 'K'], codes: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'] },
  5: { names: ['D', 'F', 'J', 'K', 'L'], codes: ['KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'] },
};
const DIFFICULTY_ORDER = ['easy', 'normal', 'hard', 'expert'];
const COLORS = ['#70f28b', '#ff667d', '#ffe066', '#55b9ff', '#ff9f43'];
const hexToRgb = (hex) => { const value = parseInt(hex.slice(1), 16); return `${value >> 16},${(value >> 8) & 255},${value & 255}`; };
// Мягкие световые пятна: рисуются готовой картинкой, это дешевле градиента в каждом кадре.
function makeGlow(rgb) {
  const sprite = document.createElement('canvas');
  sprite.width = 128; sprite.height = 64;
  const painter = sprite.getContext('2d');
  painter.scale(1, .5);
  const gradient = painter.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, `rgba(${rgb},1)`);
  gradient.addColorStop(.4, `rgba(${rgb},.42)`);
  gradient.addColorStop(1, `rgba(${rgb},0)`);
  painter.fillStyle = gradient;
  painter.fillRect(0, 0, 128, 128);
  return sprite;
}
const GLOWS = COLORS.map((color) => makeGlow(hexToRgb(color)));
const GLOW_WHITE = makeGlow('233,251,255');
const drawNoteSprite = createNoteRenderer(COLORS);
// Столб света по дорожке: сужается кверху вместе с панелью и гаснет к дальнему концу.
function drawLaneColumn(context, geo, lane, reach, alpha) {
  const { laneWidth, left, horizon, hitY, topWidth, laneCount } = geo;
  const topY = hitY - (hitY - horizon) * reach;
  const t = (topY - horizon) / (hitY - horizon);
  const laneTopL = left + (laneWidth - topWidth) / 2 + topWidth * lane / laneCount;
  const laneBotL = left + laneWidth * lane / laneCount;
  const laneTopR = laneTopL + topWidth / laneCount;
  const laneBotR = laneBotL + laneWidth / laneCount;
  const beam = context.createLinearGradient(0, hitY, 0, topY);
  beam.addColorStop(0, `${COLORS[lane]}${alpha}`);
  beam.addColorStop(1, `${COLORS[lane]}00`);
  context.fillStyle = beam;
  context.beginPath();
  context.moveTo(laneBotL, hitY); context.lineTo(laneBotR, hitY);
  context.lineTo(laneTopR + (laneBotR - laneTopR) * t, topY); context.lineTo(laneTopL + (laneBotL - laneTopL) * t, topY);
  context.closePath(); context.fill();
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const $ = (root, key) => root.querySelector(`[data-pg="${key}"]`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function number(key, fallback, min, max) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null || raw === '') return fallback;
    const value = Number(raw);
    return Number.isFinite(value) ? clamp(value, min, max) : fallback;
  } catch { return fallback; }
}

function loadProgress() {
  try {
    const value = JSON.parse(localStorage.getItem('zg.sync.progress.v1') || '{}');
    return {
      clears: [...new Set((value.clears || []).map(String))].slice(0, 500),
      eighty: [...new Set((value.eighty || []).map(String))].slice(0, 500),
      bestAccuracy: clamp(Number(value.bestAccuracy) || 0, 0, 100),
      bestScore: clamp(Number(value.bestScore) || 0, 0, 999999999),
      bestCombo: clamp(Number(value.bestCombo) || 0, 0, 999999),
      fullCombo: Boolean(value.fullCombo),
    };
  } catch { return { clears: [], eighty: [], bestAccuracy: 0, bestScore: 0, bestCombo: 0, fullCombo: false }; }
}

export function mountPulse(view) {
  let destroyed = false;
  let state = 'title';
  let session = 0;
  let raf = 0;
  let chart = null;
  let notes = [];
  let noteCursor = 0;
  let chartPromise = null;
  let countdownEnd = 0;
  let countdownValue = 0;
  let score = 0;
  let combo = 0;
  let maxCombo = 0;
  let energy = 0;
  let judged = 0;
  let quality = 0;
  let perfect = 0;
  let great = 0;
  let good = 0;
  let misses = 0;
  let hits = 0;
  let holds = 0;
  let holdTicks = 0;
  let lastJudge = null;
  let lastOffset = 0;
  let offsetSum = 0;
  let offsetCount = 0;
  let difficulty = 'normal';
  try { difficulty = localStorage.getItem('zg.pulse.difficulty') || 'normal'; } catch {}
  if (!DIFFICULTIES[difficulty]) difficulty = 'normal';
  let laneCount = 4;
  let laneNames = LANE_SETS[4].names;
  let laneCodes = LANE_SETS[4].codes;
  let noteSpeed = number('zg.pulse.speed', 1.1, .7, 1.8);
  let autoSpeedEnabled = number('zg.pulse.autoSpeed', 1, 0, 1) === 1;
  let lookahead = 2.15 / noteSpeed;
  let overdriveUntil = 0;
  let overdriveCapacity = 0;
  let overdriveActivations = 0;
  let calibration = number('zg.pulse.offset', 0, -200, 200);
  let sfxEnabled = number('zg.pulse.sfx', 1, 0, 1) === 1;
  let progress = loadProgress();
  const pressed = new Set();
  const activeHolds = new Map();
  const pointerLanes = new Map();
  const effects = [];
  const voices = new Set();
  let comboPulseAt = 0;
  let comboPulseValue = 0;
  const analyzer = new RhythmChart();
  const reduced = () => document.body.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const track = Player.current;

  function applyDifficulty(id) {
    const level = DIFFICULTIES[id] || DIFFICULTIES.normal;
    laneCount = level.lanes;
    laneNames = LANE_SETS[laneCount].names;
    laneCodes = LANE_SETS[laneCount].codes;
    overdriveUntil = 0;
    overdriveCapacity = 0;
  }
  applyDifficulty(difficulty);

  view.innerHTML = `<section class="pulse-shell sync-shell" data-state="title" style="--lane-count:${laneCount}">
    <header class="pulse-head"><div><span class="pulse-kicker">ГЛАВНАЯ СЦЕНА · SOLO</span><h1>Синхронизация</h1></div><div class="pulse-head-status"><i></i><span>Единый отклик · сложность меняет чарт</span></div></header>
    <div class="pulse-layout">
      <section class="pulse-stage sync-stage" aria-label="Сцена ритм-игры">
        <canvas class="pulse-canvas sync-canvas" tabindex="0" aria-label="Нажимайте ${laneNames.join(' ')} в момент пересечения нот с линией. Длинные ноты удерживайте. Пробел активирует Overdrive."></canvas>
        <div class="sync-now"><img data-pg="cover" alt=""><span><b data-pg="track">${track ? esc(track.title) : 'Трек не выбран'}</b><small data-pg="artist">${track ? esc(artistsText(track.artists)) : 'Выберите музыку'}</small></span></div>
        <div class="pulse-hud">
          <div class="sync-score-block"><div class="sync-stars" data-pg="stars" aria-label="0 из 5 звёзд"></div><small>СЧЁТ</small><b data-pg="score">0</b></div>
          <div class="pulse-energy"><small data-pg="multiplier" data-multiplier="1">×1</small><span role="progressbar" aria-label="Заряд Overdrive" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-pg="energyMeter"><i data-pg="energyBar"></i></span><output data-pg="overdrive">OVERDRIVE</output></div>
          <div class="sync-run-stats"><div><small>ТОЧНОСТЬ</small><b data-pg="accuracy">—</b></div><div><small>СЕРИЯ</small><b data-pg="combo">0</b></div></div>
        </div>
        <div class="sync-judgement" data-pg="judgement" aria-live="polite"></div>
        <div class="sync-chart-info" data-pg="chartInfo">Ноты строятся из атак музыкального потока</div>
        <button class="sync-calibrate-open" data-pg-action="calibrate" title="Пройти калибровку задержки (C)">Калибровка · C</button>
        <div class="pulse-overlay" data-pg="overlay"></div>
      </section>
      <aside class="pulse-side">
        <section class="pulse-track"><span class="pulse-side-label">ВЫСТУПЛЕНИЕ</span><div><img data-pg="sideCover" alt=""><span><b data-pg="sideTrack">${track ? esc(track.title) : 'Трек не выбран'}</b><small data-pg="sideArtist">${track ? esc(artistsText(track.artists)) : 'Запустите музыку перед игрой'}</small></span></div></section>
        <section class="pulse-difficulty"><span class="pulse-side-label">СЛОЖНОСТЬ</span><div data-pg="difficulties">${DIFFICULTY_ORDER.map((id) => `<button data-difficulty="${id}" aria-pressed="${id === difficulty}"><span>${DIFFICULTIES[id].label}</span><small>${DIFFICULTIES[id].lanes === 5 ? '5 клавиш · максимум' : '4 клавиши'}</small></button>`).join('')}</div></section>
        <section class="pulse-stats"><div><small>РЕКОРД</small><b data-pg="bestScore">${progress.bestScore.toLocaleString('ru-RU')}</b></div><div><small>СЕРИЯ</small><b data-pg="bestCombo">${progress.bestCombo}</b></div><div><small>ПРОЙДЕНО</small><b data-pg="clears">${progress.clears.length}</b></div></section>
        <section class="pulse-settings">
          <label><span>Скорость нот <output data-pg="speed">${noteSpeed.toFixed(2)}×</output></span><input data-pg="noteSpeed" aria-label="Скорость движения нот" type="range" min="0.7" max="1.8" step="0.05" value="${noteSpeed}"></label>
          <label><span>Калибровка <output data-pg="offset">${calibration} мс</output></span><input data-pg="calibration" aria-label="Калибровка игрового тайминга" type="range" min="-200" max="200" step="5" value="${calibration}"></label>
          <button class="pulse-calibrate-button" data-pg-action="calibrate"><span>Пройти калибровку</span><kbd>C</kbd></button>
          <button class="pulse-sfx" data-pg-action="auto-speed" aria-pressed="${autoSpeedEnabled}"><span>Автоскорость</span><i></i></button>
          <button class="pulse-sfx" data-pg-action="sfx" aria-pressed="${sfxEnabled}"><span>Звук попаданий</span><i></i></button>
          <small>Автоскорость подстраивается под темп и плотность трека. Окна попадания не меняются. Калибровка сохраняется.</small>
        </section>
        <div class="pulse-diagnostics" data-pg="diagnostics">Аудиосинхронизация · готово</div>
      </aside>
    </div>
    <footer class="pulse-controls sync-controls"></footer>
  </section>`;

  const root = view.querySelector('.pulse-shell');
  const stage = root.querySelector('.pulse-stage');
  const canvas = root.querySelector('canvas');
  const context = canvas.getContext('2d', { alpha: true });
  // 3D-сцена на отдельном WebGL-холсте позади панели. Подключается лениво; при любой ошибке
  // холст удаляется, и приложение рисует прежний 2D-фон.
  const stage3dCanvas = document.createElement('canvas');
  stage3dCanvas.className = 'pulse-stage3d';
  stage3dCanvas.setAttribute('aria-hidden', 'true');
  stage.insertBefore(stage3dCanvas, canvas);
  let stage3d = null;
  let stage3dInitMs = null;
  const stage3dStartedAt = performance.now();
  import('./pulse-stage3d.js').then(async (module) => {
    if (destroyed) return;
    let candidate = null;
    try {
      candidate = module.createStage3D(stage3dCanvas, { eco: document.body.classList.contains('perf-eco') });
      // Пока шейдеры компилируются, продолжаем рисовать лёгкий 2D-фон. WebGL появляется
      // только после готовности, поэтому первый тяжёлый кадр не попадает на экран.
      await candidate.ready;
      if (destroyed) { candidate.dispose(); return; }
      // Даём 2D-фону ещё один кадр, затем скрыто выводим первый WebGL-кадр:
      // создание буферов и загрузка геометрии не попадают в видимую анимацию.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      if (destroyed) { candidate.dispose(); return; }
      candidate.resize(width, height, dpr);
      candidate.render({ now: performance.now(), bands: scene.bands, bass: 0, mid: 0.5, energy: 0, overdrive: false, reduced: true });
      if (destroyed) { candidate.dispose(); return; }
      stage3d = candidate;
      stage3dInitMs = performance.now() - stage3dStartedAt;
      resize(true);
      // Метка нужна стилям: на эксперте холсту задан непрозрачный фон, который закрыл бы 3D-сцену.
      stage.classList.add('has-stage3d');
    } catch {
      candidate?.dispose();
      stage3d = null;
      stage3dCanvas.remove();
    }
  }).catch(() => { if (!destroyed) stage3dCanvas.remove(); });
  const overlay = $(root, 'overlay');
  /* Переход между состояниями диалога: старый кадр уходит в призрачный слой и растворяется,
     новый появляется сразу. Разметка обновляется синхронно — счётчики и прогресс не теряются. */
  const ghost = document.createElement('div');
  ghost.className = 'pulse-overlay-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  let ghostTimer = 0;
  let dimTimer = 0;
  /** Служебные метки уходящего кадра не должны мешать живому: по ним ищутся счётчики и кнопки. */
  const stripState = (node) => {
    if (node.nodeType !== 1) return;
    for (const attr of [...node.attributes]) if (attr.name.startsWith('data-pg')) node.removeAttribute(attr.name);
    for (const child of node.children) stripState(child);
  };
  /** Старый кадр переезжает в призрачный слой и растворяется. */
  const beginSwap = () => {
    const live = [...overlay.childNodes].filter((node) => node !== ghost);
    if (!live.length) return false;
    clearTimeout(ghostTimer);
    if (reduced()) { live.forEach((node) => node.remove()); return true; }
    ghost.replaceChildren(...live);
    live.forEach(stripState);
    ghost.classList.remove('is-out');
    void ghost.offsetWidth;
    ghost.classList.add('is-out');
    ghostTimer = setTimeout(() => {
      ghost.replaceChildren();
      ghost.classList.remove('is-out');
      if (![...overlay.childNodes].some((node) => node !== ghost)) { ghost.remove(); overlay.classList.remove('is-in'); }
    }, 240);
    return true;
  };
  /** Смена состояния диалога: карточка уходит, новая появляется, затемнение гаснет вместе с ними. */
  const swapOverlay = (html, nextState, render) => {
    const had = beginSwap();
    const wasOut = overlay.classList.contains('is-out');
    if (render) render(); else overlay.innerHTML = html;
    overlay.insertBefore(ghost, overlay.firstChild);
    overlay.dataset.pgState = nextState;
    if (!had || wasOut) {
      overlay.classList.remove('is-out');
      overlay.classList.add('is-in');
      clearTimeout(dimTimer);
      dimTimer = setTimeout(() => overlay.classList.remove('is-in'), 320);
    } else overlay.classList.remove('is-out');
    if (!html && !render) overlay.classList.add('is-out');
  };
  let calibrationReturnState = 'title';
  const calibrator = new PulseCalibration(overlay, {
    context: () => AudioFX.ctx,
    current: () => calibration,
    apply(value) {
      calibration = clamp(Number(value) || 0, -200, 200);
      const slider = $(root, 'calibration');
      if (slider) slider.value = String(calibration);
      text('offset', `${calibration} мс`);
      try { localStorage.setItem('zg.pulse.offset', String(calibration)); } catch {}
    },
    close: () => closeCalibration(),
  });
  function openCalibration() {
    if (destroyed || state === 'calibrate') return false;
    if (['play', 'countdown'].includes(state)) {
      pause();
      calibrationReturnState = 'pause';
    } else if (state === 'prepare') {
      // Старый запуск не должен неожиданно начать игру поверх калибровщика.
      session++;
      calibrationReturnState = 'title';
    } else calibrationReturnState = state;
    Player.pause();
    calibrator.open();
    setState('calibrate');
    return true;
  }
  function closeCalibration() {
    if (state !== 'calibrate') return;
    calibrator.close();
    setState(calibrationReturnState);
  }
  let width = 1;
  let height = 1;
  let dpr = 1;
  let lastFrame = performance.now();
  let fps = 60;
  let fpsFrames = 0;
  let fpsAt = performance.now();
  let drawTotal = 0;
  let drawCount = 0;
  let drawMax = 0;
  const judgementEl = $(root, 'judgement');
  const difficultyButtons = [...root.querySelectorAll('[data-difficulty]')];
  const elementCache = new Map();

  function element(key) {
    let el = elementCache.get(key);
    if (!el?.isConnected) {
      el = $(root, key);
      if (el) elementCache.set(key, el);
    }
    return el;
  }
  function text(key, value) {
    const el = element(key);
    if (el && el.textContent !== String(value)) el.textContent = value;
  }
  function accuracy() { return judged ? Math.round(quality / judged * 1000) / 10 : 0; }
  function starCount() {
    const target = chart?.targetScore || Math.max(1, notes.length * 3000);
    const ratio = score / target;
    const thresholds = [.08, .25, .45, .68, .88];
    return thresholds.filter((threshold) => ratio >= threshold).length;
  }
  function baseMultiplier() { return Math.min(4, 1 + Math.floor(combo / 10)); }
  function multiplier() { return baseMultiplier() * (overdriveUntil > rawTime() ? 2 : 1); }
  function outputLatency() {
    const value = Number(AudioFX.ctx?.outputLatency);
    return Number.isFinite(value) && value > 0 ? Math.min(.5, value) : 0;
  }
  function rawTime() { return Math.max(0, (Player.audio.currentTime || 0) - outputLatency()); }
  function clock() { return rawTime() + calibration / 1000; }

  function updateTrack() {
    const current = Player.current;
    const title = current?.title || 'Трек не выбран';
    const artist = current ? artistsText(current.artists) : 'Запустите музыку перед игрой';
    text('track', title); text('sideTrack', title);
    text('artist', artist); text('sideArtist', artist);
    const src = current && typeof cover === 'function' ? cover(current, 300) : '';
    for (const key of ['cover', 'sideCover']) {
      const image = element(key);
      if (image && image.getAttribute('src') !== src) src ? image.src = src : image.removeAttribute('src');
    }
  }

  function updateHud() {
    text('score', Math.round(score).toLocaleString('ru-RU'));
    text('combo', combo);
    text('accuracy', judged ? `${accuracy().toLocaleString('ru-RU')}%` : '—');
    text('bestCombo', Math.max(maxCombo, progress.bestCombo));
    text('bestScore', Math.max(progress.bestScore, Math.round(score)).toLocaleString('ru-RU'));
    text('clears', progress.clears.length);
    const stars = starCount();
    const starEl = element('stars');
    if (starEl && starEl.dataset.value !== String(stars)) {
      starEl.dataset.value = String(stars);
      starEl.setAttribute('aria-label', `${stars} из 5 звёзд`);
      starEl.innerHTML = Array.from({ length: 5 }, (_, index) => `<span class="${index < stars ? 'earned' : ''}">★</span>`).join('');
    }
    const meter = element('energyMeter');
    if (meter) {
      meter.setAttribute('aria-valuenow', String(Math.round(energy)));
      meter.setAttribute('aria-label', overdriveUntil > rawTime() ? 'Overdrive активен' : 'Заряд Overdrive');
    }
    const bar = element('energyBar');
    if (bar) bar.style.width = `${clamp(energy, 0, 100)}%`;
    const overdriving = overdriveUntil > rawTime();
    const mult = multiplier();
    const multEl = element('multiplier');
    if (multEl) {
      multEl.textContent = `×${mult}`;
      multEl.style.setProperty('--streak', String(baseMultiplier() >= 4 ? 100 : Math.round((combo % 10) * 10)));
    }
    root.classList.toggle('is-overdrive', overdriving);
    root.classList.toggle('overdrive-ready', !overdriving && energy >= 50);
    text('overdrive', overdriving ? `OVERDRIVE · ${Math.max(1, Math.ceil(overdriveUntil - rawTime()))} с` : energy >= 50 ? 'ПРОБЕЛ · OVERDRIVE' : 'ЗАРЯД OVERDRIVE');
    const odButton = root.querySelector('[data-pg-action="overdrive"]');
    if (odButton) {
      odButton.disabled = state !== 'play' || overdriving || energy < 50;
      odButton.classList.toggle('ready', state === 'play' && !overdriving && energy >= 50);
    }
    root.dataset.difficulty = difficulty;
    difficultyButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.difficulty === difficulty));
      button.disabled = !['title', 'result'].includes(state);
    });
    if (chart) text('chartInfo', `${DIFFICULTIES[difficulty].label} · ${chart.notes.length} нот · ${chart.bpm} BPM · ${noteSpeed.toFixed(2)}×`);
    if (state === 'play') {
      const next = nextNote();
      text('diagnostics', `${fps} FPS · ${next ? `следующая ${laneNames[next.lane]} · ${Math.max(0, next.time - rawTime()).toFixed(2)} с` : 'финиш'} · аудиочасы`);
    }
  }

  function resetStats() {
    noteCursor = 0;
    score = combo = maxCombo = judged = quality = perfect = great = good = misses = hits = holds = holdTicks = 0;
    energy = 0;
    lastJudge = null;
    lastOffset = 0;
    offsetSum = offsetCount = 0;
    overdriveUntil = 0;
    overdriveCapacity = 0;
    overdriveActivations = 0;
    comboPulseAt = 0;
    comboPulseValue = 0;
    pressed.clear();
    activeHolds.clear();
    effects.length = 0;
    notes = chart ? chart.notes.map((note) => ({ ...note, state: 'pending', judgement: null, ticks: 0 })) : [];
    delete root.dataset.result;
    updateHud();
  }

  function setState(next) {
    if (state === 'calibrate' && next !== 'calibrate') calibrator.close();
    state = next;
    root.dataset.state = next;
    for (const button of root.querySelectorAll('[data-lane]')) button.disabled = next !== 'play';
    const pause = root.querySelector('[data-pg-action="pause"]');
    if (pause) {
      pause.disabled = !['play', 'countdown', 'pause'].includes(next);
      const paused = next === 'pause';
      const label = pause.querySelector('.pulse-pause-label');
      if (label) label.textContent = paused ? 'Далее' : 'Пауза';
      const glyph = pause.querySelector('.i');
      if (glyph) glyph.innerHTML = (window.ICONS || {})[paused ? 'play' : 'pause'] || '';
      pause.title = paused ? 'Далее (P)' : 'Пауза (P)';
    }
    if (next === 'title') {
      swapOverlay(`<div class="pulse-dialog"><span class="pulse-kicker">ВАШ ВЫХОД НА СЦЕНУ</span><h2>Поймайте ритм.<br>Зажгите зал.</h2><p>Нажимайте <b>${laneNames.join(' ')}</b>, когда нота коснётся круглого рецептора. Длинные ноты удерживайте. Светлые фразы заряжают Overdrive.</p>${Player.current ? '<button class="pulse-primary" data-pg-action="start">Начать выступление</button>' : '<button class="pulse-primary" data-pg-action="music">Сначала выбрать музыку</button>'}<small>Сложность выбирается справа · Enter — старт · P — пауза</small></div>`, next);
    } else if (next === 'prepare') {
      swapOverlay('<div class="pulse-dialog compact"><span class="pulse-kicker">ГОТОВИМ ВАШ ЧАРТ</span><h2>Слушаем трек</h2><p data-pg="prepareText">Читаем аудиопоток</p><div class="sync-prepare-meter"><i data-pg="prepareBar"></i></div><small>Атаки и ритм превращаются в ноты до начала выступления.</small></div>', next);
    } else if (next === 'countdown') {
      countdownValue = 0;
      swapOverlay(`<div class="pulse-countdown"><small>ПРИГОТОВЬТЕСЬ</small><b data-pg="count">3</b><span>${laneNames.join(' ')} · длинную ноту удерживайте · Space — Overdrive</span></div>`, next);
    } else if (next === 'play') swapOverlay('', next);
    else if (next === 'calibrate') swapOverlay('', next, () => calibrator.render());
    else if (next === 'pause') {
      swapOverlay('<div class="pulse-dialog compact"><span class="pulse-kicker">ВЫСТУПЛЕНИЕ ПРИОСТАНОВЛЕНО</span><h2>Пауза</h2><p>Музыка и ноты остановлены в одной точке.</p><button class="pulse-primary" data-pg-action="resume">Продолжить</button><button class="pulse-secondary" data-pg-action="calibrate">Калибровать задержку · C</button><button class="pulse-secondary" data-pg-action="restart">Начать заново</button><button class="pulse-secondary" data-pg-action="title">Сменить сложность</button></div>', next);
    } else if (next === 'result') {
      const stars = starCount();
      const total = notes.length;
      const goodTotal = great + good;
      const share = (value) => (total ? Math.round(value / total * 100) : 0);
      const average = offsetCount ? Math.round(offsetSum / offsetCount * 1000) : 0;
      const flawless = judged > 0 && misses === 0;
      swapOverlay(`<div class="pulse-dialog result"><span class="pulse-kicker">ВЫСТУПЛЕНИЕ ЗАВЕРШЕНО · ${DIFFICULTIES[difficulty].label.toUpperCase()}</span><div class="sync-result-stars">${Array.from({ length: 5 }, (_, index) => `<span class="${index < stars ? 'earned' : ''}">★</span>`).join('')}</div><h2>${stars === 5 ? 'Блестяще!' : stars >= 3 ? 'Отличное шоу' : 'Ещё один дубль'}</h2><div class="pulse-result-score">${Math.round(score).toLocaleString('ru-RU')}<small>ОЧКОВ</small></div>${flawless ? '<div class="sync-result-plate">БЕЗ ПРОМАХОВ</div>' : ''}<div class="sync-result-stats"><div><small>ВСЕГО НОТ</small><b>${total}</b></div><div><small>ИДЕАЛЬНЫХ</small><b>${perfect} · ${share(perfect)}%</b></div><div><small>ХОРОШИХ</small><b>${goodTotal} · ${share(goodTotal)}%</b></div><div><small>ПРОПУЩЕНО</small><b>${misses} · ${share(misses)}%</b></div><div><small>ЛУЧШАЯ СЕРИЯ</small><b>${maxCombo}</b></div><div><small>СРЕДНЕЕ ОТКЛОНЕНИЕ</small><b>${average > 0 ? '+' : ''}${average} мс</b></div></div><button class="pulse-primary" data-pg-action="restart">Сыграть ещё раз</button><button class="pulse-secondary" data-pg-action="title">Сменить сложность</button></div>`, next);
    }
    for (const button of overlay.querySelectorAll('[data-pg-action]')) {
      button.addEventListener('click', (event) => { event.stopPropagation(); onClick(event); });
    }
    updateHud();
    if (next === 'pause') {
      pauseDrawTime = clock();
      draw(performance.now());
    } else startLoop();
  }

  async function prepare() {
    if (!Player.current) throw new Error('Сначала выберите трек');
    const key = `${Player.current.id}:${Player.audio.src}:${difficulty}`;
    if (chart && chart.key === key) return chart;
    if (chartPromise?.key === key) return chartPromise.promise;
    const sourceTrack = Player.current;
    const promise = analyzer.load(sourceTrack, Player.audio, (value, label) => {
      if (destroyed) return;
      text('prepareText', label);
      const bar = $(root, 'prepareBar');
      if (bar) bar.style.width = `${Math.round(value * 100)}%`;
    }, difficulty).then((value) => {
      if (!destroyed && Player.current === sourceTrack && `${Player.current?.id}:${Player.audio.src}:${difficulty}` === key) {
        value.key = key;
        chart = value;
        notes = chart.notes.map((note) => ({ ...note, state: 'pending' }));
        applyAutomaticSpeed();
      }
      return value;
    }).finally(() => { if (chartPromise?.key === key) chartPromise = null; });
    chartPromise = { key, promise };
    return promise;
  }

  let activeTrackId = String(track?.id || '');
  async function begin() {
    if (destroyed || ['prepare', 'countdown'].includes(state)) return false;
    if (!Player.current) { toast('Сначала включите трек', { iconName: 'note' }); return false; }
    activeTrackId = String(Player.current.id);
    const token = ++session;
    resetStats();
    setState('prepare');
    try {
      const expectedId = String(Player.current.id);
      const streamReady = () => Boolean(Player.audio.src) && Player.audio.dataset.trackId === expectedId;
      if (!streamReady()) {
        // Старый src во время смены трека не является готовым потоком. Если загрузка уже
        // идёт, просто ждём; собственный _load сам проверит актуальность запроса.
        if (!Player.audio.src) Player.playAt(Player.index);
        for (let i = 0; i < 150 && !streamReady(); i++) await wait(100);
        if (!streamReady()) throw new Error('Аудиопоток не загрузился. Проверьте соединение и повторите.');
      }
      await prepare();
      if (destroyed || token !== session) return false;
      if (!notes.length) throw new Error('В этом фрагменте не найдено подходящих атак. Попробуйте другой трек.');
      resetStats();
      Player.seek(0);
      Player.pause();
      countdownEnd = performance.now() + 3000;
      setState('countdown');
      AudioFX.ctx?.resume().catch(() => {});
      return true;
    } catch (error) {
      if (destroyed || token !== session) return false;
      setState('title');
      toast(error.message || 'Не удалось построить чарт', { error: true });
      return false;
    }
  }

  let pausedFrom = 'play';
  let countdownRemaining = 0;
  function pause(pauseAudio = true) {
    if (!['play', 'countdown'].includes(state)) return false;
    pausedFrom = state;
    countdownRemaining = state === 'countdown' ? Math.max(0, countdownEnd - performance.now()) : 0;
    clearInput();
    setState('pause');
    if (pauseAudio) Player.pause();
    return true;
  }
  function resume() {
    if (state !== 'pause' || destroyed) return false;
    if (pausedFrom === 'countdown') {
      countdownEnd = performance.now() + countdownRemaining;
      setState('countdown');
      Player.pause();
    } else {
      setState('play');
      Player.play();
    }
    lastFrame = performance.now();
    AudioFX.ctx?.resume().catch(() => {});
    startLoop();
    return true;
  }
  function finish(completed = true) {
    if (destroyed || state === 'result') return false;
    clearInput();
    root.dataset.result = completed ? 'complete' : 'interrupted';
    if (completed) {
      const id = String(Player.current?.id || 'unknown');
      if (!progress.clears.includes(id)) progress.clears.push(id);
      if (accuracy() >= 80 && !progress.eighty.includes(id)) progress.eighty.push(id);
      progress.bestAccuracy = Math.max(progress.bestAccuracy, accuracy());
      progress.fullCombo ||= judged > 0 && misses === 0 && notes.every((note) => ['hit', 'skipped'].includes(note.state));
    }
    progress.bestScore = Math.max(progress.bestScore, Math.round(score));
    progress.bestCombo = Math.max(progress.bestCombo, maxCombo);
    try { localStorage.setItem('zg.sync.progress.v1', JSON.stringify(progress)); } catch {}
    setState('result');
    Player.pause();
    tone(completed ? 'complete' : 'miss');
    return true;
  }

  function advanceNoteCursor() {
    while (noteCursor < notes.length && ['hit', 'miss', 'skipped'].includes(notes[noteCursor].state)) noteCursor++;
  }
  function nextNote(lane = null) {
    for (let i = noteCursor; i < notes.length; i++) {
      const note = notes[i];
      if (note.state === 'pending' && (lane == null || note.lane === lane)) return note;
    }
    return null;
  }

  function activateOverdrive(forcedTime = null) {
    const time = forcedTime == null ? rawTime() : forcedTime;
    if (state !== 'play' || energy < 50 || overdriveUntil > time) return false;
    overdriveCapacity = energy;
    overdriveUntil = time + 10;
    overdriveActivations++;
    lastJudge = 'overdrive';
    effects.push({ lane: -1, at: performance.now(), kind: 'overdrive', life: 280 });
    tone('overdrive');
    updateHud();
    return true;
  }

  function bounceJudgement() {
    if (reduced() || !judgementEl) return;
    judgementEl.getAnimations().forEach((animation) => animation.cancel());
    judgementEl.animate([
      { opacity: .35, transform: 'translateY(5px) scale(.92)' },
      { opacity: 1, transform: 'translateY(0) scale(1.06)', offset: .62 },
      { opacity: 1, transform: 'translateY(0) scale(1)' },
    ], { duration: 170, easing: 'ease-out' });
  }

  function judge(note, kind, offset) {
    const weight = kind === 'perfect' ? 1 : kind === 'great' ? .85 : .6;
    judged++;
    quality += weight;
    hits++;
    if (kind === 'perfect') perfect++;
    else if (kind === 'great') great++;
    else good++;
    combo++;
    maxCombo = Math.max(maxCombo, combo);
    if (combo > 1 && combo % 10 === 0) { comboPulseAt = performance.now(); comboPulseValue = combo; }
    if (note.overdrive && overdriveUntil <= rawTime()) energy = clamp(energy + 20, 0, 100);
    const base = kind === 'perfect' ? 1000 : kind === 'great' ? 700 : 400;
    score += Math.round(base * baseMultiplier() * (overdriveUntil > rawTime() ? 2 : 1));
    note.judgement = kind;
    lastJudge = kind;
    lastOffset = offset;
    offsetSum += offset;
    offsetCount++;
    note.state = note.duration ? 'holding' : 'hit';
    if (note.duration) { activeHolds.set(note.lane, note); holds++; }
    effects.push({ lane: note.lane, at: performance.now(), kind, life: kind === 'perfect' ? 460 : 380 });
    bounceJudgement();
    tone(kind, note.lane);
  }

  function miss(note, broken = false) {
    if (!note || ['hit', 'miss'].includes(note.state)) return;
    note.state = 'miss';
    note.judgement = broken ? 'broken' : 'miss';
    activeHolds.delete(note.lane);
    if (!broken) judged++;
    else quality = Math.max(0, quality - .4);
    misses++;
    combo = 0;
    lastJudge = broken ? 'broken' : 'miss';
    lastOffset = 0;
    effects.push({ lane: note.lane, at: performance.now(), kind: 'miss', life: 300 });
    bounceJudgement();
    tone('miss', note.lane);
  }

  function press(lane, forcedTime = null) {
    if (state !== 'play' || destroyed || pressed.has(lane)) return false;
    pressed.add(lane);
    const time = forcedTime == null ? clock() : forcedTime;
    const suspended = notes.find((note) => note.lane === lane && note.state === 'holding');
    if (suspended) {
      if (time <= suspended.time + suspended.duration + HIT_WINDOWS.good) {
        activeHolds.set(lane, suspended);
        lastJudge = 'hold';
        return true;
      }
      miss(suspended, true);
      return false;
    }
    let target = null;
    let distance = Infinity;
    for (let i = noteCursor; i < notes.length; i++) {
      const note = notes[i];
      if (note.lane !== lane || note.state !== 'pending') continue;
      const delta = time - note.time;
      if (Math.abs(delta) <= HIT_WINDOWS.good && Math.abs(delta) < distance) { target = note; distance = Math.abs(delta); }
      if (note.time > time + HIT_WINDOWS.good) break;
    }
    if (!target) { judgeEmpty(lane); return false; }
    const offset = time - target.time;
    const kind = distance <= HIT_WINDOWS.perfect ? 'perfect' : distance <= HIT_WINDOWS.great ? 'great' : 'good';
    judge(target, kind, offset);
    return true;
  }

  function judgeEmpty(lane) {
    combo = 0;
    lastJudge = 'empty';
    effects.push({ lane, at: performance.now(), kind: 'empty', life: 300 });
  }
  function release(lane, forcedTime = null) {
    pressed.delete(lane);
    const note = activeHolds.get(lane);
    if (!note) return;
    const offset = (forcedTime == null ? clock() : forcedTime) - (note.time + note.duration);
    if (offset < -HIT_WINDOWS.good) { miss(note, true); return; }
    // Точное отпускание в конце удержания приносит бонус: отсечку видно на полосе.
    if (Math.abs(offset) <= HIT_WINDOWS.perfect) {
      score += Math.round(250 * multiplier());
      lastJudge = 'hold';
      lastOffset = offset;
    }
  }
  function clearInput() {
    pressed.clear();
    activeHolds.clear();
    pointerLanes.clear();
    for (const button of root.querySelectorAll('[data-lane].pressed')) button.classList.remove('pressed');
  }

  function update(time) {
    if (state !== 'play') return;
    if (overdriveUntil) {
      // Таймер эффекта живёт на необработанных аудиочасах, а не на скорректированных
      // часах попадания: калибровка не должна удлинять или укорачивать Overdrive.
      const audioTime = rawTime();
      if (audioTime >= overdriveUntil) { overdriveUntil = 0; overdriveCapacity = 0; energy = 0; }
      else energy = overdriveCapacity * clamp((overdriveUntil - audioTime) / 10, 0, 1);
    }
    advanceNoteCursor();
    for (let i = noteCursor; i < notes.length; i++) {
      const note = notes[i];
      if (note.state === 'pending' && note.time > time + HIT_WINDOWS.good) break;
      if (note.state === 'pending' && time > note.time + HIT_WINDOWS.good) miss(note);
      if (note.state === 'holding') {
        const end = note.time + note.duration;
        if (!activeHolds.has(note.lane)) {
          if (time > end + HIT_WINDOWS.good) miss(note, true);
          continue;
        }
        if (time >= end) {
          note.state = 'hit';
          activeHolds.delete(note.lane);
          score += Math.round((350 + note.duration * 300) * multiplier());
          lastJudge = 'hold';
          effects.push({ lane: note.lane, at: performance.now(), kind: 'great', life: 380 });
          bounceJudgement();
          tone('great', note.lane);
        } else {
          const tick = Math.floor(clamp((time - note.time) / note.duration, 0, 1) * 10);
          if (tick > (note.ticks || 0)) {
            score += (tick - (note.ticks || 0)) * 30 * multiplier();
            holdTicks += tick - (note.ticks || 0);
            note.ticks = tick;
          }
        }
      }
    }
    const last = notes[notes.length - 1];
    const duration = Number(Player.audio.duration) || chart?.duration || 0;
    const audioTime = Number(Player.audio.currentTime) || 0;
    if (duration > 0) {
      if (Player.audio.ended || audioTime >= duration - .03) finish(true);
    } else if (last && rawTime() > last.time + last.duration + 1.25) finish(true);
  }

  let noiseBuffer = null;
  function tone(kind, lane = null) {
    if (!sfxEnabled || !AudioFX.ctx || AudioFX.ctx.state !== 'running') return;
    const ctx = AudioFX.ctx;
    const output = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : ctx.createGain();
    if (output.pan) output.pan.value = lane == null ? 0 : clamp(lane / Math.max(1, laneCount - 1) - .5, -.5, .5) * 1.2;
    output.connect(ctx.destination);
    let pending = 0;
    const register = (source, nodes) => {
      pending++;
      voices.add(source);
      source.onended = () => {
        voices.delete(source);
        for (const node of nodes) { try { node.disconnect(); } catch {} }
        if (--pending === 0) output.disconnect();
      };
    };
    const ping = (frequency, endFrequency, peak, duration, type = 'sine', delay = 0) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const at = ctx.currentTime + delay;
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, at);
      if (endFrequency && endFrequency !== frequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, at + duration * .8);
      gain.gain.setValueAtTime(.0001, at);
      gain.gain.exponentialRampToValueAtTime(peak, at + .006);
      gain.gain.exponentialRampToValueAtTime(.0001, at + duration);
      oscillator.connect(gain).connect(output);
      register(oscillator, [oscillator, gain]);
      oscillator.start(at);
      oscillator.stop(at + duration + .02);
    };
    const frequency = { perfect: 880, great: 660, good: 520, miss: 120, complete: 740, overdrive: 440 }[kind] || 420;
    const peak = { perfect: .012, great: .01, good: .007, miss: .008, complete: .012, overdrive: .012 }[kind] || .007;
    const long = kind === 'complete' || kind === 'overdrive';
    const target = kind === 'overdrive' ? 880 : kind === 'complete' ? 1100 : kind === 'miss' ? 70 : frequency;
    ping(frequency, target, peak, long ? .32 : kind === 'miss' ? .12 : .085, kind === 'miss' ? 'triangle' : 'sine');
    if (kind === 'perfect' || kind === 'great') ping(frequency * 2, frequency * 2, peak * .32, .045, 'triangle', .004);
    if (long) ping(frequency * 1.5, target * 1.5, peak * .35, .28, 'sine', .035);

    // Очень короткий фильтрованный щелчок добавляет тактильность без громкого писка.
    if (['perfect', 'great', 'good'].includes(kind)) {
      if (!noiseBuffer) {
        noiseBuffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .06), ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        let seed = 17;
        for (let index = 0; index < data.length; index++) {
          seed = seed * 16807 % 2147483647;
          data[index] = (seed / 2147483647 * 2 - 1) * .45;
        }
      }
      const source = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      const at = ctx.currentTime;
      source.buffer = noiseBuffer;
      filter.type = 'highpass'; filter.frequency.value = 2800;
      gain.gain.setValueAtTime(.004, at);
      gain.gain.exponentialRampToValueAtTime(.0001, at + .035);
      source.connect(filter).connect(gain).connect(output);
      register(source, [source, filter, gain]);
      source.start(at);
      source.stop(at + .045);
    }
  }

  const staticLayer = document.createElement('canvas');
  const staticContext = staticLayer.getContext('2d', { alpha: true });
  let staticBuilds = 0;
  function geometry() {
    // Панель узкая, как в Festival: около половины сцены внизу и умеренное сужение к горизонту.
    const laneWidth = Math.min(width * .46, 640);
    const left = (width - laneWidth) / 2;
    const horizon = Math.max(100, height * .19);
    const hitY = height - Math.max(138, height * .23);
    const topWidth = laneWidth * .45;
    return { laneWidth, left, horizon, hitY, topWidth };
  }

  // Звёзды статичного неба: координаты детерминированы, чтобы фон не дрожал между кадрами.
  const STARS = Array.from({ length: 90 }, (_, index) => {
    const hash = (seed) => { const value = Math.sin(seed * 12.9898) * 43758.5453; return value - Math.floor(value); };
    return { x: hash(index * 1.31 + 1), y: hash(index * 2.17 + 5), r: .5 + hash(index * 3.7) * 1.1, a: .18 + hash(index * 5.3) * .5 };
  });
  function renderStatic() {
    staticLayer.width = canvas.width;
    staticLayer.height = canvas.height;
    const target = staticContext;
    target.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { laneWidth, left, horizon, hitY, topWidth } = geometry();
    target.clearRect(0, 0, width, height);
    if (!stage3d) {
      // Небо: тёмный градиент, сияние у горизонта и звёзды.
      const bg = target.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#05060d'); bg.addColorStop(.5, '#0a0c18'); bg.addColorStop(1, '#10131f');
      target.fillStyle = bg; target.fillRect(0, 0, width, height);
      const light = target.createRadialGradient(width * .5, horizon, 0, width * .5, horizon, width * .62);
      light.addColorStop(0, 'rgba(188,178,244,.22)'); light.addColorStop(.45, 'rgba(172,232,208,.07)'); light.addColorStop(1, 'rgba(0,0,0,0)');
      target.fillStyle = light; target.fillRect(0, 0, width, height);
      for (const star of STARS) {
        target.fillStyle = `rgba(233,240,255,${star.a})`;
        target.beginPath(); target.arc(star.x * width, star.y * horizon, star.r, 0, Math.PI * 2); target.fill();
      }
      // Пол сцены: внизу темнее, чтобы толпа читалась силуэтами.
      const floor = target.createLinearGradient(0, horizon, 0, height);
      floor.addColorStop(0, 'rgba(4,5,10,0)'); floor.addColorStop(1, 'rgba(4,5,10,.55)');
      target.fillStyle = floor; target.fillRect(0, horizon, width, height - horizon);
    }
    // Лучи, колонны, толпа и фейерверк рисуются в draw(): они живут в такт музыке, а не висят картинкой.
    const trackGradient = target.createLinearGradient(0, horizon, 0, height);
    trackGradient.addColorStop(0, 'rgba(5,7,13,.9)'); trackGradient.addColorStop(.62, 'rgba(7,9,16,.94)'); trackGradient.addColorStop(1, '#0a0d17');
    target.fillStyle = trackGradient; target.beginPath();
    target.moveTo(left + (laneWidth - topWidth) / 2, horizon); target.lineTo(left + (laneWidth + topWidth) / 2, horizon);
    target.lineTo(left + laneWidth, height); target.lineTo(left, height); target.closePath(); target.fill();
    // Многослойное покрытие панели: боковая глубина, чередование дорожек и направляющие
    // перспективы. Статичные детали строятся только при изменении размера сцены.
    target.save();
    target.beginPath();
    target.moveTo(left + (laneWidth - topWidth) / 2, horizon); target.lineTo(left + (laneWidth + topWidth) / 2, horizon);
    target.lineTo(left + laneWidth, height); target.lineTo(left, height); target.closePath(); target.clip();
    const sheen = target.createLinearGradient(left, 0, left + laneWidth, 0);
    sheen.addColorStop(0, 'rgba(130,166,220,.015)'); sheen.addColorStop(.5, 'rgba(190,214,255,.055)'); sheen.addColorStop(1, 'rgba(130,166,220,.015)');
    target.fillStyle = sheen; target.fillRect(left, horizon, laneWidth, height - horizon);
    for (let lane = 0; lane < laneCount; lane++) {
      if (lane % 2) continue;
      const laneBottom = left + laneWidth * lane / laneCount;
      const laneTop = left + (laneWidth - topWidth) / 2 + topWidth * lane / laneCount;
      target.fillStyle = 'rgba(205,224,255,.018)';
      target.beginPath();
      target.moveTo(laneTop, horizon); target.lineTo(laneTop + topWidth / laneCount, horizon);
      target.lineTo(laneBottom + laneWidth / laneCount, height); target.lineTo(laneBottom, height); target.closePath(); target.fill();
    }
    for (const depth of [.12, .3, .52, .76, .94]) {
      const eased = Math.pow(depth, 1.62);
      const y = horizon + eased * (hitY - horizon);
      const currentWidth = topWidth + (laneWidth - topWidth) * eased;
      const currentLeft = left + (laneWidth - currentWidth) / 2;
      target.strokeStyle = `rgba(195,216,255,${(.025 + depth * .045).toFixed(3)})`;
      target.lineWidth = 1;
      target.beginPath(); target.moveTo(currentLeft, y); target.lineTo(currentLeft + currentWidth, y); target.stroke();
    }
    const hitDeck = target.createLinearGradient(0, hitY - 32, 0, hitY + 42);
    hitDeck.addColorStop(0, 'rgba(105,145,210,0)'); hitDeck.addColorStop(.58, 'rgba(105,145,210,.055)'); hitDeck.addColorStop(1, 'rgba(5,8,16,.22)');
    target.fillStyle = hitDeck; target.fillRect(left, hitY - 32, laneWidth, 74);
    target.restore();
    // Дальний край панели: мягкое свечение над кромкой — панель читается объёмной.
    const farEdge = target.createLinearGradient(0, horizon - 26, 0, horizon);
    farEdge.addColorStop(0, 'rgba(172,232,208,0)'); farEdge.addColorStop(1, 'rgba(172,232,208,.14)');
    target.fillStyle = farEdge;
    target.beginPath();
    target.moveTo(left + (laneWidth - topWidth) / 2 - 18, horizon - 26); target.lineTo(left + (laneWidth + topWidth) / 2 + 18, horizon - 26);
    target.lineTo(left + (laneWidth + topWidth) / 2, horizon); target.lineTo(left + (laneWidth - topWidth) / 2, horizon); target.closePath(); target.fill();
    // Мягкое синее свечение у основания панели — как в Festival. Пульсирующая часть добавляется в draw().
    target.save();
    target.beginPath();
    target.moveTo(left + (laneWidth - topWidth) / 2, horizon); target.lineTo(left + (laneWidth + topWidth) / 2, horizon);
    target.lineTo(left + laneWidth, height); target.lineTo(left, height); target.closePath(); target.clip();
    const baseGlow = target.createRadialGradient(width / 2, height, 0, width / 2, height, laneWidth * .62);
    baseGlow.addColorStop(0, 'rgba(86,152,255,.24)'); baseGlow.addColorStop(1, 'rgba(86,152,255,0)');
    target.fillStyle = baseGlow; target.fillRect(left, height - laneWidth * .62, laneWidth, laneWidth * .62);
    target.restore();
    // Разделители дорожек гаснут к горизонту: так панель уходит вглубь, а не выглядит плоской сеткой.
    const rail = target.createLinearGradient(0, horizon, 0, height);
    rail.addColorStop(0, 'rgba(206,226,255,.14)'); rail.addColorStop(1, 'rgba(206,226,255,.6)');
    const divider = target.createLinearGradient(0, horizon, 0, height);
    divider.addColorStop(0, 'rgba(206,226,255,0)'); divider.addColorStop(1, 'rgba(206,226,255,.14)');
    for (let lane = 0; lane <= laneCount; lane++) {
      const bottom = left + laneWidth * lane / laneCount;
      const top = left + (laneWidth - topWidth) / 2 + topWidth * lane / laneCount;
      const edge = lane === 0 || lane === laneCount;
      target.strokeStyle = edge ? rail : divider;
      target.lineWidth = edge ? 1.5 : 1;
      target.beginPath(); target.moveTo(top, horizon); target.lineTo(bottom, height); target.stroke();
    }
    // Кромка горизонта: тонкая светлая линия, яркая в середине.
    const horizonLine = target.createLinearGradient(left + (laneWidth - topWidth) / 2, 0, left + (laneWidth + topWidth) / 2, 0);
    horizonLine.addColorStop(0, 'rgba(206,226,255,0)'); horizonLine.addColorStop(.5, 'rgba(206,226,255,.5)'); horizonLine.addColorStop(1, 'rgba(206,226,255,0)');
    target.strokeStyle = horizonLine; target.lineWidth = 1.5;
    target.beginPath(); target.moveTo(left + (laneWidth - topWidth) / 2, horizon + .5); target.lineTo(left + (laneWidth + topWidth) / 2, horizon + .5); target.stroke();
    staticBuilds++;
  }

  // ---------- Живая сцена: лучи, арка и зал откликаются на музыку ----------
  const freq = new Uint8Array(1024);
  const BAND_COUNT = 14;
  const scene = { bass: 0, mid: 0, high: 0, energy: 0, bands: new Float32Array(BAND_COUNT) };
  function readSpectrum() {
    const analyser = AudioFX.analyser;
    if (!AudioFX.ready || !analyser || state !== 'play') {
      scene.bass *= .9; scene.mid *= .9; scene.high *= .9; scene.energy *= .9;
      for (let band = 0; band < BAND_COUNT; band++) scene.bands[band] *= .9;
      return scene;
    }
    analyser.getByteFrequencyData(freq);
    const bins = analyser.frequencyBinCount;
    const hz = (analyser.context?.sampleRate || 48000) / analyser.fftSize;
    const bassEnd = Math.max(2, Math.round(160 / hz));
    const midEnd = Math.max(bassEnd + 1, Math.round(2000 / hz));
    const highEnd = Math.min(bins, Math.round(6000 / hz));
    let bass = 0;
    let mid = 0;
    let high = 0;
    for (let i = 1; i < highEnd; i++) {
      const value = freq[i] / 255;
      if (i < bassEnd) bass += value;
      else if (i < midEnd) mid += value;
      else high += value;
    }
    scene.bass = bass / Math.max(1, bassEnd - 1);
    scene.mid = mid / Math.max(1, midEnd - bassEnd);
    scene.high = high / Math.max(1, highEnd - midEnd);
    scene.energy = (scene.bass + scene.mid + scene.high) / 3;
    // Полосы для световых колонн: логарифмическая раскладка по спектру и мягкое сглаживание.
    for (let band = 0; band < BAND_COUNT; band++) {
      const from = Math.floor(Math.pow(band / BAND_COUNT, 1.6) * (highEnd - 1));
      const to = Math.max(from + 1, Math.floor(Math.pow((band + 1) / BAND_COUNT, 1.6) * (highEnd - 1)));
      let sum = 0;
      for (let i = from; i < to && i < bins; i++) sum += freq[i] / 255;
      const value = Math.min(1, sum / Math.max(1, to - from) * 1.35);
      scene.bands[band] += (value - scene.bands[band]) * .4;
    }
    return scene;
  }

  // Фейерверк: залп из 16 искр с затуханием, список чистится по возрасту.
  const fireworks = [];
  let lastFirework = 0;
  function spawnFirework(now, horizon) {
    const palette = ['172,232,208', '188,178,244', '243,184,207', '242,207,139'];
    const parts = [];
    for (let index = 0; index < 16; index++) {
      const angle = index / 16 * Math.PI * 2;
      const speed = 70 + (index % 3) * 28;
      parts.push({ vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
    }
    fireworks.push({ at: now, x: width * (.1 + Math.random() * .8), y: horizon * (.18 + Math.random() * .5), rgb: palette[fireworks.length % palette.length], parts });
    if (fireworks.length > 6) fireworks.shift();
  }
  function drawFireworks(now) {
    if (!fireworks.length) return;
    context.globalCompositeOperation = 'lighter';
    for (let index = fireworks.length - 1; index >= 0; index--) {
      const burst = fireworks[index];
      const age = now - burst.at;
      if (age > 1500) { fireworks.splice(index, 1); continue; }
      const seconds = age / 1000;
      context.fillStyle = `rgba(${burst.rgb},${(1 - age / 1500).toFixed(3)})`;
      for (const part of burst.parts) {
        context.fillRect(burst.x + part.vx * seconds, burst.y + part.vy * seconds + 60 * seconds * seconds, 3, 3);
      }
      if (age < 240) {
        context.beginPath(); context.arc(burst.x, burst.y, 9 * (1 - age / 240), 0, Math.PI * 2); context.fill();
      }
    }
    context.globalCompositeOperation = 'source-over';
  }

  // Небо над залом: тёплая заливка и фейерверк в Overdrive. Рисуется и поверх 2D-фона, и поверх 3D-сцены.
  function drawSkyOverdrive(now, overdriving, horizon, wash = true) {
    if (overdriving) {
      if (wash) {
        const flash = .5 + .5 * Math.sin(now * .012);
        const glow = context.createRadialGradient(width * .5, horizon, 0, width * .5, horizon, width * .5);
        glow.addColorStop(0, `rgba(242,207,139,${(.14 + flash * .12).toFixed(3)})`);
        glow.addColorStop(1, 'rgba(242,207,139,0)');
        context.fillStyle = glow;
        context.fillRect(0, 0, width, height);
      }
      if (!reduced() && now - lastFirework > 520) { lastFirework = now; spawnFirework(now, horizon); }
    }
    drawFireworks(now);
  }

  function drawScene(now, overdriving, live) {
    const { laneWidth, left, horizon, topWidth } = geometry();
    // Сцена рисуется позади панели: панель — плотный объект, а не стекло.
    context.save();
    context.beginPath();
    context.rect(0, 0, width, height);
    context.moveTo(left + (laneWidth - topWidth) / 2, horizon); context.lineTo(left + (laneWidth + topWidth) / 2, horizon);
    context.lineTo(left + laneWidth, height); context.lineTo(left, height); context.closePath();
    context.clip('evenodd');

    // Лучи со сцены: четыре мягких пучка, качаются и светлеют от баса.
    context.globalCompositeOperation = 'lighter';
    const beams = [[.05, '172,232,208'], [.17, '188,178,244'], [.95, '188,178,244'], [.83, '243,184,207']];
    for (let index = 0; index < beams.length; index++) {
      const [position, rgb] = beams[index];
      const sway = Math.sin(now * .0008 + index * 1.9) * .05 + (position - .5) * live.mid * .12;
      const from = position * width;
      const to = width * .5 + (position + sway - .5) * width * .55;
      const gradient = context.createLinearGradient(from, 0, to, height * .92);
      gradient.addColorStop(0, `rgba(${rgb},1)`); gradient.addColorStop(1, `rgba(${rgb},0)`);
      context.globalAlpha = Math.min(.3, .05 + live.bass * .17 + (overdriving ? .07 : 0));
      context.fillStyle = gradient;
      context.beginPath();
      context.moveTo(from - 7, 0); context.lineTo(from + 7, 0);
      context.lineTo(to + width * .055, height * .92); context.lineTo(to - width * .055, height * .92);
      context.closePath(); context.fill();
    }
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';

    // Дымка у горизонта светится в такт.
    const haze = context.createLinearGradient(0, horizon - 46, 0, horizon + 70);
    haze.addColorStop(0, 'rgba(172,232,208,0)');
    haze.addColorStop(.45, `rgba(172,232,208,${(.05 + live.energy * .1).toFixed(3)})`);
    haze.addColorStop(1, 'rgba(188,178,244,0)');
    context.fillStyle = haze;
    context.fillRect(0, horizon - 46, width, 116);

    // Световые колонны по бокам: уровень из спектра, как на концертных экранах.
    const columnWidth = Math.max(16, width * .032);
    const columnBottom = height * .62;
    const step = (columnBottom - horizon * .34) / BAND_COUNT;
    const segment = Math.max(5, step * .6);
    for (const side of [0, 1]) {
      const x = side ? width - columnWidth - width * .04 : width * .04;
      for (let band = 0; band < BAND_COUNT; band++) {
        const level = live.bands[side ? BAND_COUNT - 1 - band : band];
        const lit = band < Math.round(level * BAND_COUNT);
        const y = columnBottom - (band + 1) * step;
        const tone = band / (BAND_COUNT - 1) < .5 ? '172,232,208' : '188,178,244';
        context.fillStyle = lit ? `rgba(${tone},.6)` : `rgba(${tone},.07)`;
        context.beginPath(); context.roundRect(x, y, columnWidth, segment, 3); context.fill();
      }
    }

    drawSkyOverdrive(now, overdriving, horizon);

    // Толпа: два ряда силуэтов, подпрыгивают от баса, у части подняты руки и светящиеся палочки.
    for (const [baseY, stepX, scale] of [[height * .88, 30, 1], [height * .99, 23, 1.3]]) {
      const count = Math.ceil(width / stepX);
      for (let index = 0; index < count; index++) {
        const x = index * stepX + (index % 3) * 4 + (scale > 1 ? 9 : 0);
        const hop = live.bass * (9 + (index % 4) * 4) * (.55 + .45 * Math.sin(now * .0045 + index * 1.7));
        const y = baseY - hop;
        context.fillStyle = 'rgba(3,4,10,.8)';
        context.beginPath(); context.arc(x, y - 13 * scale, 4.4 * scale, 0, Math.PI * 2); context.fill();
        context.fillRect(x - 5.5 * scale, y - 8 * scale, 11 * scale, 26 * scale);
        if (index % 4 === 1) {
          context.fillRect(x - 7 * scale, y - 27 * scale, 2.4 * scale, 17 * scale);
          context.fillRect(x + 4.6 * scale, y - 27 * scale, 2.4 * scale, 17 * scale);
        }
        if (index % 5 === 2) {
          context.fillStyle = index % 2 ? 'rgba(172,232,208,.8)' : 'rgba(188,178,244,.8)';
          context.fillRect(x + 6 * scale, y - 31 * scale - hop * .4, 2.2 * scale, 9 * scale);
        }
      }
    }
    context.restore();
  }

  function draw(now) {
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    context.drawImage(staticLayer, 0, 0, width, height);
    const overdrivingNow = overdriveUntil > rawTime();
    const live = reduced() ? { bass: 0, mid: 0, high: 0, energy: 0, bands: scene.bands } : readSpectrum();
    const { laneWidth, left, horizon, hitY, topWidth } = geometry();
    // Дорожка остаётся неподвижной при попаданиях и Overdrive: отклик дают свет и частицы,
    // а смещение рецепторов и нот больше не мешает точному чтению тайминга.
    if (stage3d) {
      stage3d.render({ now, bands: live.bands, bass: live.bass, mid: live.mid, energy: live.energy, overdrive: overdrivingNow, reduced: reduced() });
      // Небо остаётся на 2D-холсте: фейерверк и заливка рисуются позади панели, как и на 2D-фоне.
      context.save();
      context.beginPath();
      context.rect(0, 0, width, height);
      context.moveTo(left + (laneWidth - topWidth) / 2, horizon); context.lineTo(left + (laneWidth + topWidth) / 2, horizon);
      context.lineTo(left + laneWidth, height); context.lineTo(left, height); context.closePath();
      context.clip('evenodd');
      // Заливку не рисуем: у 3D-сцены свой отклик на Overdrive, а пелена поверх неё только мешает.
      drawSkyOverdrive(now, overdrivingNow, horizon, false);
      context.restore();
    } else drawScene(now, overdrivingNow, live);
    const time = state === 'pause' ? pauseDrawTime : clock();
    const overdriving = overdriveUntil > rawTime();
    // Пульс панели: основание и рельсы светятся в такт басу.
    if (!reduced() && live.bass > .02) {
      const pulse = Math.min(1, live.bass * 1.2);
      const glow = context.createRadialGradient(width / 2, height, 0, width / 2, height, laneWidth * .62);
      glow.addColorStop(0, `rgba(86,152,255,${(.2 * pulse).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(86,152,255,0)');
      context.save();
      context.beginPath();
      context.moveTo(left + (laneWidth - topWidth) / 2, horizon); context.lineTo(left + (laneWidth + topWidth) / 2, horizon);
      context.lineTo(left + laneWidth, height); context.lineTo(left, height); context.closePath(); context.clip();
      context.fillStyle = glow;
      context.fillRect(left, height - laneWidth * .62, laneWidth, laneWidth * .62);
      context.restore();
      context.strokeStyle = `rgba(206,226,255,${(.24 * pulse).toFixed(3)})`;
      context.lineWidth = 2;
      for (const side of [0, 1]) {
        const bottom = side ? left + laneWidth : left;
        const top = side ? left + (laneWidth + topWidth) / 2 : left + (laneWidth - topWidth) / 2;
        context.beginPath(); context.moveTo(top, horizon); context.lineTo(bottom, height); context.stroke();
      }
    }
    for (let lane = 0; lane < laneCount; lane++) {
      const bottomL = left + laneWidth * lane / laneCount;
      const bottomR = left + laneWidth * (lane + 1) / laneCount;
      const topL = left + (laneWidth - topWidth) / 2 + topWidth * lane / laneCount;
      const topR = left + (laneWidth - topWidth) / 2 + topWidth * (lane + 1) / laneCount;
      context.fillStyle = pressed.has(lane) ? `${COLORS[lane]}1c` : lane % 2 ? 'rgba(0,0,0,.06)' : 'rgba(255,255,255,.01)';
      context.beginPath(); context.moveTo(topL, horizon); context.lineTo(topR, horizon); context.lineTo(bottomR, hitY + 40); context.lineTo(bottomL, hitY + 40); context.closePath(); context.fill();
    }
    // Тактовые линии едут вместе с нотами: каждая четвёртая — граница такта.
    // Если оценка попала в полудоли, тактовую сетку рисуем по удвоенному периоду.
    const rawPeriod = chart?.period || 0;
    const period = rawPeriod > .15 && rawPeriod < .42 ? rawPeriod * 2 : rawPeriod;
    if (period > .15) {
      const phase = chart?.beatPhase || 0;
      const first = Math.ceil((time - .12 - phase) / period);
      const last = Math.floor((time + lookahead - phase) / period);
      for (let beat = first; beat <= last; beat++) {
        const until = phase + beat * period - time;
        const eased = Math.pow(clamp(1 - until / lookahead, 0, 1), 1.62);
        const y = horizon + eased * (hitY - horizon);
        const currentWidth = topWidth + (laneWidth - topWidth) * eased;
        const bar = ((beat % 4) + 4) % 4 === 0;
        context.strokeStyle = bar ? 'rgba(206,226,255,.11)' : 'rgba(206,226,255,.045)';
        context.lineWidth = bar ? 1.5 : 1;
        context.beginPath(); context.moveTo((width - currentWidth) / 2, y); context.lineTo((width + currentWidth) / 2, y); context.stroke();
      }
    }
    if (overdriving) {
      // Овердрайв: полотно светится, по краям бегут молнии.
      const glow = context.createLinearGradient(0, horizon, 0, hitY + 40);
      glow.addColorStop(0, 'rgba(255,214,90,.06)');
      glow.addColorStop(.55, 'rgba(140,200,255,.10)');
      glow.addColorStop(1, 'rgba(255,214,90,.20)');
      context.fillStyle = glow;
      context.beginPath();
      context.moveTo(left + (laneWidth - topWidth) / 2, horizon); context.lineTo(left + (laneWidth + topWidth) / 2, horizon);
      context.lineTo(left + laneWidth, hitY + 40); context.lineTo(left, hitY + 40); context.closePath(); context.fill();
      // Молнии идут по наклонным краям панели: панель сужается кверху, и прямые линии у её
      // нижних углов оказывались бы снаружи.
      const boltSeed = Math.floor(now / 70);
      const span = hitY + 40 - horizon;
      // Молнии мигают, поэтому при уменьшении движения их не рисуем — как и остальные эффекты.
      if (!reduced()) for (let side = 0; side < 2; side++) {
        context.strokeStyle = side ? 'rgba(150,215,255,.9)' : 'rgba(255,214,90,.9)';
        context.lineWidth = 2.5;
        context.beginPath();
        const segments = 9;
        for (let i = 0; i <= segments; i++) {
          const y = horizon + (hitY + 25 - horizon) * (i / segments);
          const currentWidth = topWidth + (laneWidth - topWidth) * clamp((y - horizon) / span, 0, 1);
          const edge = side ? left + (laneWidth + currentWidth) / 2 + 5 : left + (laneWidth - currentWidth) / 2 - 5;
          const noise = Math.sin((boltSeed + i * 7 + side * 13) * 12.9898) * 43758.5453;
          const x = edge + (i === 0 ? 0 : (noise - Math.floor(noise) - .5) * 26);
          if (i === 0) context.moveTo(x, y); else context.lineTo(x, y);
        }
        context.stroke();
      }
    }
    // Тонкая световая ось связывает рецепторы и помогает поймать момент пересечения,
    // но остаётся под нотами и не превращается в отвлекающую полосу.
    const hitLine = context.createLinearGradient(left, 0, left + laneWidth, 0);
    hitLine.addColorStop(0, 'rgba(220,244,255,0)');
    hitLine.addColorStop(.18, overdriving ? 'rgba(255,222,150,.32)' : 'rgba(220,244,255,.2)');
    hitLine.addColorStop(.5, overdriving ? 'rgba(255,239,194,.68)' : 'rgba(235,250,255,.52)');
    hitLine.addColorStop(.82, overdriving ? 'rgba(255,222,150,.32)' : 'rgba(220,244,255,.2)');
    hitLine.addColorStop(1, 'rgba(220,244,255,0)');
    context.fillStyle = hitLine;
    context.fillRect(left, hitY - 1, laneWidth, 2);
    const keyRadiusX = laneWidth / laneCount * .34;
    const keyWidth = laneWidth / laneCount * .82;
    const keyHeight = Math.max(8, keyWidth * .23);
    // Ожидание: рецептор разгорается, когда нота уже близко, — попадание читается заранее.
    const approach = new Array(laneCount).fill(0);
    if (state === 'play' || state === 'pause') {
      for (let i = noteCursor; i < notes.length; i++) {
        const note = notes[i];
        if (note.state !== 'pending') continue;
        const until = note.time - time;
        if (until > lookahead) break;
        if (until < -.05) continue;
        const value = clamp(1 - until / .3, 0, 1);
        if (value > approach[note.lane]) approach[note.lane] = value;
      }
    }
    // Отклик: рецептор на мгновение вырастает после попадания.
    const bump = new Array(laneCount).fill(0);
    for (let index = effects.length - 1; index >= 0; index--) {
      const effect = effects[index];
      if (effect.lane < 0 || effect.kind === 'miss' || effect.kind === 'empty') continue;
      const value = clamp(1 - (now - effect.at) / 200, 0, 1);
      if (value > bump[effect.lane]) bump[effect.lane] = value;
    }
    for (let lane = 0; lane < laneCount; lane++) {
      const keyX = left + laneWidth * (lane + .5) / laneCount;
      const down = pressed.has(lane);
      const ready = approach[lane];
      const glowWidth = keyWidth * (1 + bump[lane] * .11 + ready * .025);
      const glowHeight = keyHeight * (1 + bump[lane] * .07 + ready * .015);
      if (ready > 0 && !reduced()) {
        context.globalAlpha = ready * .55;
        context.drawImage(GLOWS[lane], keyX - glowWidth * .95, hitY - glowHeight * 1.6, glowWidth * 1.9, glowHeight * 3.2);
        context.globalAlpha = 1;
      }
      drawPulseReceptor(context, {
        x: keyX, y: hitY, width: keyWidth, height: keyHeight, color: COLORS[lane], label: laneNames[lane],
        down, ready, bump: reduced() ? 0 : bump[lane], overdriving,
      });
    }
    // Столбы света и вспышки на линии попадания рисуются до нот: попадание зажигает дорожку,
    // но не закрывает ноты, которые идут следом.
    if (!reduced() && effects.length) {
      const geo = { laneWidth, left, horizon, hitY, topWidth, laneCount };
      for (let index = effects.length - 1; index >= 0; index--) {
        const effect = effects[index];
        if (effect.lane < 0 || effect.kind === 'miss' || effect.kind === 'empty') continue;
        const age = now - effect.at;
        const column = clamp(1 - age / 240, 0, 1);
        if (column > 0) {
          context.globalAlpha = column;
          drawLaneColumn(context, geo, effect.lane, .5, '66');
          context.globalAlpha = 1;
        }
        const streak = clamp(1 - age / 130, 0, 1);
        if (streak > 0) {
          const laneX = left + laneWidth * (effect.lane + .5) / laneCount;
          const reach = laneWidth / laneCount * (.5 + (1 - streak) * .4);
          context.globalAlpha = streak * .9;
          context.fillStyle = '#ffffff';
          context.beginPath(); context.roundRect(laneX - reach, hitY - 1.5, reach * 2, 3, 1.5); context.fill();
          context.globalAlpha = 1;
        }
      }
      if (state === 'play' && activeHolds.size) {
        for (const lane of activeHolds.keys()) drawLaneColumn(context, geo, lane, .45, '30');
      }
    }
    if (state === 'play' || state === 'pause') {
      // Ореолы нот — первым проходом, чтобы не ложиться поверх ближних нот.
      if (!reduced()) {
        for (let i = noteCursor; i < notes.length; i++) {
          const note = notes[i];
          if (['hit', 'miss', 'skipped'].includes(note.state)) continue;
          const until = note.time - time;
          if (until > lookahead) break;
          const holding = note.state === 'holding';
          if (holding ? time > note.time + note.duration + .2 : until < -.2) continue;
          const p = holding ? 1 : clamp(1 - until / lookahead, 0, 1);
          const eased = Math.pow(p, 1.62);
          const y = horizon + eased * (hitY - horizon);
          const currentWidth = topWidth + (laneWidth - topWidth) * eased;
          const x = left + (laneWidth - currentWidth) / 2 + currentWidth * (note.lane + .5) / laneCount;
          const noteWidth = currentWidth / laneCount * .82;
          const noteHeight = Math.max(5, noteWidth * .23);
          const strength = note.overdrive || overdriving ? .5 : .28;
          context.globalAlpha = strength * (.5 + eased * .5);
          context.drawImage(note.overdrive ? GLOW_WHITE : GLOWS[note.lane], x - noteWidth * .95, y - noteHeight * 1.9, noteWidth * 1.9, noteHeight * 3.8);
          context.globalAlpha = 1;
        }
      }
      for (let i = noteCursor; i < notes.length; i++) {
        const note = notes[i];
        if (['hit', 'miss', 'skipped'].includes(note.state)) continue;
        const until = note.time - time;
        if (until > lookahead) break;
        const holding = note.state === 'holding';
        if (holding ? time > note.time + note.duration + .2 : until < -.2) continue;
        const p = holding ? 1 : clamp(1 - until / lookahead, 0, 1);
        const eased = Math.pow(p, 1.62);
        const y = horizon + eased * (hitY - horizon);
        const currentWidth = topWidth + (laneWidth - topWidth) * eased;
        const currentLeft = left + (laneWidth - currentWidth) / 2;
        const x = currentLeft + currentWidth * (note.lane + .5) / laneCount;
        const noteWidth = currentWidth / laneCount * .82;
        const noteHeight = Math.max(5, noteWidth * .23);
        const laneColor = note.overdrive ? '#e9fbff' : COLORS[note.lane];
        if (note.duration) {
          // Хвост удержания идёт точно по оси дорожки: обе точки считаются одной проекцией,
          // поэтому дальний конец сам сходится в перспективу и не вылезает из дорожки.
          const endP = clamp(1 - (note.time + note.duration - time) / lookahead, 0, 1);
          const endEased = Math.pow(endP, 1.62);
          const endY = horizon + endEased * (hitY - horizon);
          const endWidth = topWidth + (laneWidth - topWidth) * endEased;
          const endX = left + (laneWidth - endWidth) / 2 + endWidth * (note.lane + .5) / laneCount;
          if (Math.abs(y - endY) > 1) {
            const beamHead = noteWidth * .14;
            const beamTail = endWidth / laneCount * .82 * .075;
            const fade = context.createLinearGradient(x, y, endX, endY);
            fade.addColorStop(0, note.overdrive ? 'rgba(169,238,255,.88)' : `${laneColor}cc`);
            fade.addColorStop(1, note.overdrive ? 'rgba(169,238,255,0)' : `${laneColor}00`);
            context.fillStyle = fade;
            context.beginPath();
            context.moveTo(x - beamHead, y); context.lineTo(x + beamHead, y);
            context.lineTo(endX + beamTail, endY); context.lineTo(endX - beamTail, endY);
            context.closePath(); context.fill();
            // Светлая сердцевина: хвост читается как луч, а не как полоса.
            const core = context.createLinearGradient(x, y, endX, endY);
            core.addColorStop(0, 'rgba(255,255,255,.6)'); core.addColorStop(1, 'rgba(255,255,255,0)');
            context.fillStyle = core;
            context.beginPath();
            context.moveTo(x - beamHead * .34, y); context.lineTo(x + beamHead * .34, y);
            context.lineTo(endX + beamTail * .34, endY); context.lineTo(endX - beamTail * .34, endY);
            context.closePath(); context.fill();
          }
          // Отсечка отпускания: маленькая метка на дальнем конце, по размеру своей глубины.
          // Пока конец удержания дальше видимой зоны, метки нет: иначе она висела бы на горизонте.
          const markAlpha = clamp(endP * 8, 0, 1);
          if (markAlpha > 0) {
            const markWidth = endWidth / laneCount * .82 * .22;
            const markHeight = 3 + endEased * 3;
            context.globalAlpha = markAlpha;
            context.fillStyle = note.overdrive ? '#ffffff' : laneColor;
            context.beginPath(); context.roundRect(endX - markWidth / 2, endY - markHeight / 2, markWidth, markHeight, markHeight / 2); context.fill();
            context.globalAlpha = 1;
          }
        }
        // Объёмная нота из кэшированного спрайта: цветной контур, светлое ядро,
        // отдельные маркеры удержания и Overdrive. Дорогое свечение уже запечено.
        drawNoteSprite(context, { lane: note.lane, x, y, width: noteWidth, height: noteHeight, hold: Boolean(note.duration), special: note.overdrive });
      }
    }
    // Каждая десятая связка даёт короткий упругий отклик всей панели, не закрывая ноты.
    const comboAge = now - comboPulseAt;
    if (comboAge >= 0 && comboAge < 420 && !reduced()) {
      const progress = comboAge / 420;
      const alpha = (1 - progress) * .75;
      context.globalAlpha = alpha;
      context.strokeStyle = overdriving ? '#ffe3a3' : '#e9fbff';
      context.lineWidth = 2 * (1 - progress) + .5;
      context.beginPath();
      context.ellipse(width / 2, hitY, laneWidth * (.18 + progress * .34), keyHeight * (1 + progress * 1.8), 0, 0, Math.PI * 2);
      context.stroke();
      context.fillStyle = '#f3f8ff';
      context.font = '700 12px Inter, sans-serif';
      context.textAlign = 'center'; context.textBaseline = 'middle';
      context.fillText(`СЕРИЯ ${comboPulseValue}`, width / 2, hitY - keyHeight * 2.4 - progress * 12);
      context.globalAlpha = 1;
    }
    // Передышка: до следующей ноты далеко — подсказываем, что это пауза в музыке, а не сбой.
    if (state === 'play') {
      const upcoming = nextNote();
      const wait = upcoming ? upcoming.time - time : 0;
      if (wait > 2.2) {
        context.globalAlpha = clamp((wait - 2.2) / .5, 0, 1) * .85;
        context.fillStyle = '#e9fdff';
        context.font = '600 18px Inter, sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(`ПЕРЕДЫШКА · ${Math.max(1, Math.ceil(wait - 1.2))} с`, width / 2, horizon + (hitY - horizon) * .42);
        context.globalAlpha = 1;
      }
    }
    // Эффекты: вспышка на рецепторе, расходящееся кольцо и искры. Массив чистится всегда —
    // иначе при «уменьшении движения» он рос бы без конца.
    for (let index = effects.length - 1; index >= 0; index--) {
      const effect = effects[index];
      const age = now - effect.at;
      const life = effect.life || 380;
      if (age > life) { effects.splice(index, 1); continue; }
      if (reduced()) continue;
      const fade = 1 - age / life;
      if (effect.lane < 0) {
        // Overdrive: не ослепительная вспышка, а быстрая упругая волна по панели.
        const progress = clamp(age / life, 0, 1);
        context.globalAlpha = fade * .18;
        context.fillStyle = '#fff3cf';
        context.fillRect(0, 0, width, height);
        context.globalAlpha = (1 - progress) * .85;
        context.strokeStyle = '#ffe3a3';
        context.lineWidth = 3 * (1 - progress) + .6;
        context.beginPath();
        context.ellipse(width / 2, hitY, laneWidth * (.12 + progress * .85), keyHeight * (1 + progress * 5), 0, 0, Math.PI * 2);
        context.stroke();
        context.globalAlpha = 1;
        continue;
      }
      const x = left + laneWidth * (effect.lane + .5) / laneCount;
      if (effect.kind === 'miss' || effect.kind === 'empty') {
        // Промах: дорожка гаснет, ноты не взрываются.
        const dim = context.createLinearGradient(0, hitY - 70, 0, hitY + 24);
        dim.addColorStop(0, 'rgba(5,6,15,0)');
        dim.addColorStop(1, 'rgba(5,6,15,.42)');
        context.globalAlpha = fade;
        context.fillStyle = dim;
        context.fillRect(left + laneWidth * effect.lane / laneCount, hitY - 70, laneWidth / laneCount, 94);
        context.globalAlpha = fade * .7;
        context.fillStyle = '#9b96af';
        for (let spark = 0; spark < 5; spark++) {
          const angle = spark * Math.PI * .4 + effect.lane;
          const distance = keyRadiusX * .5 + age * .05 + spark * 2;
          context.fillRect(x + Math.cos(angle) * distance, hitY - Math.sin(angle) * distance, 3, 3);
        }
        context.globalAlpha = 1;
        continue;
      }
      const color = COLORS[effect.lane];
      const flash = clamp(1 - age / 170, 0, 1);
      if (flash > 0) {
        context.globalAlpha = flash * .7;
        context.drawImage(GLOWS[effect.lane], x - keyRadiusX * 2.4, hitY - keyRadiusX * 1.1, keyRadiusX * 4.8, keyRadiusX * 2.2);
        context.globalAlpha = 1;
      }
      const ring = clamp(age / 330, 0, 1);
      if (ring < 1) {
        context.globalAlpha = (1 - ring) * .85;
        context.strokeStyle = color; context.lineWidth = 2;
        context.beginPath(); context.ellipse(x, hitY, keyRadiusX * (1 + ring * 1.7), keyRadiusX * (1 + ring * 1.7) * .44, 0, 0, Math.PI * 2); context.stroke();
      }
      if (effect.kind === 'perfect') {
        // Идеальное попадание: быстрое белое кольцо вдогонку цветному.
        const fast = clamp(age / 200, 0, 1);
        if (fast < 1) {
          context.globalAlpha = (1 - fast) * .75;
          context.strokeStyle = '#ffffff'; context.lineWidth = 1.5;
          context.beginPath(); context.ellipse(x, hitY, keyRadiusX * (1 + fast * 2.6), keyRadiusX * (1 + fast * 2.6) * .44, 0, 0, Math.PI * 2); context.stroke();
        }
      }
      // Короткие направленные искры читаются как энергия удара, а не как конфетти.
      const sparks = effect.kind === 'perfect' ? 16 : effect.kind === 'great' ? 11 : 8;
      for (let spark = 0; spark < sparks; spark++) {
        const angle = spark * (Math.PI * 2 / sparks) + effect.lane * 1.3;
        const distance = keyRadiusX * .55 + age * (.09 + (spark % 4) * .028) * 1.6 + (spark % 3) * 3;
        const size = 1.6 + (spark % 3) * .9;
        const px = x + Math.cos(angle) * distance;
        const py = hitY - Math.abs(Math.sin(angle)) * distance * .85 + age * .018 * (spark % 3);
        context.globalAlpha = fade * (spark % 4 === 0 ? 1 : .8);
        context.fillStyle = spark % 5 === 0 ? '#ffffff' : color;
        context.save();
        context.translate(px, py); context.rotate(angle);
        context.fillRect(-size * 1.6, -size * .32, size * 3.2, Math.max(1, size * .64));
        context.restore();
      }
      context.globalAlpha = 1;
    }
    // Удерживаемая нота: непрерывный поток искр и пульсирующее кольцо.
    if (state === 'play' && !reduced() && activeHolds.size) {
      for (const lane of activeHolds.keys()) {
        const x = left + laneWidth * (lane + .5) / laneCount;
        const pulse = (now % 240) / 240;
        context.globalAlpha = .6 * (1 - pulse);
        context.strokeStyle = COLORS[lane]; context.lineWidth = 2;
        context.beginPath(); context.ellipse(x, hitY, keyRadiusX * (1 + pulse * .9), keyRadiusX * (1 + pulse * .9) * .44, 0, 0, Math.PI * 2); context.stroke();
        context.globalAlpha = .85;
        context.fillStyle = COLORS[lane];
        for (let spark = 0; spark < 6; spark++) {
          const angle = now * .004 + spark * 1.05;
          const distance = keyRadiusX * .5 + ((now * .12 + spark * 9) % 28);
          context.fillRect(x + Math.cos(angle) * distance, hitY - Math.abs(Math.sin(angle)) * distance * .9, 2.5, 2.5);
        }
      }
      context.globalAlpha = 1;
    }
    if (lastJudge && state === 'play') {
      const labels = { perfect: 'PERFECT', great: 'GREAT', good: 'GOOD', miss: 'MISS', broken: 'HOLD BREAK', empty: 'MISS', hold: 'HOLD COMPLETE', overdrive: 'OVERDRIVE!' };
      const colors = { perfect: '#ffffff', great: '#8feaff', good: '#ffe18a', miss: '#ff7e91', broken: '#ff7e91', empty: '#aaa5b7', hold: '#8fffb1', overdrive: '#ffd65a' };
      const value = `${labels[lastJudge] || ''}${lastOffset && ['perfect', 'great', 'good'].includes(lastJudge) ? ` ${lastOffset > 0 ? '+' : ''}${Math.round(lastOffset * 1000)} мс` : ''}`;
      if (judgementEl.textContent !== value) judgementEl.textContent = value;
      if (judgementEl.dataset.kind !== lastJudge) { judgementEl.style.color = colors[lastJudge] || '#fff'; judgementEl.dataset.kind = lastJudge; }
    } else if (judgementEl.textContent) judgementEl.textContent = '';
    // Смещение тряски снимаем в конце кадра, иначе оно накопилось бы.
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  let resizeRaf = 0;
  let lastResize = 0;
  function resize(force = false) {
    if (destroyed) return;
    const now = performance.now();
    if (window.ZgResize?.active && !force && now - lastResize < 50) {
      if (!resizeRaf) resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; resize(); });
      return;
    }
    lastResize = now;
    width = Math.max(1, stage.clientWidth); height = Math.max(1, stage.clientHeight);
    const fullDpr = Math.min(devicePixelRatio || 1, 1.25);
    dpr = window.ZgResize?.active ? Math.min(fullDpr, .65) : fullDpr;
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    stage3d?.resize(width, height, dpr);
    renderStatic();
  }
  const resizeObserver = new ResizeObserver(() => resize());
  resizeObserver.observe(stage);
  const onWindowResizing = (event) => { if (!event.detail?.active) resize(true); };
  window.addEventListener('zg:window-resizing', onWindowResizing);

  let pauseDrawTime = 0;
  function targetFrameRate() {
    if (state === 'play' || state === 'countdown') {
      // Экономия и уменьшение движения не меняют игровые часы или окна попадания.
      return document.body.classList.contains('perf-eco') || reduced() ? 60 : 0;
    }
    // На экранах ожидания нет причины нагружать GPU частотой дисплея.
    return 30;
  }
  function frame(now) {
    raf = 0;
    if (destroyed || document.hidden || state === 'pause') return;
    const target = targetFrameRate();
    const interval = target ? 1000 / target : 0;
    if (interval && now - lastFrame < interval - 0.5) {
      raf = requestAnimationFrame(frame);
      return;
    }
    const dt = Math.min(.05, (now - lastFrame) / 1000);
    lastFrame = now;
    fpsFrames++;
    if (now - fpsAt > 900) { fps = Math.round(fpsFrames * 1000 / (now - fpsAt)); fpsFrames = 0; fpsAt = now; }
    if (state === 'countdown') {
      const left = countdownEnd - now;
      const count = Math.max(1, Math.ceil(left / 1000));
      if (count !== countdownValue) { countdownValue = count; text('count', count); tone('good'); }
      if (left <= 0) { setState('play'); Player.play(); }
    }
    if (state === 'play') update(clock());
    const drawStarted = performance.now();
    draw(now);
    const drawElapsed = performance.now() - drawStarted;
    drawTotal += drawElapsed; drawCount++; drawMax = Math.max(drawMax, drawElapsed);
    if (now - (frame.lastHud || 0) > 100) { updateHud(); frame.lastHud = now; }
    // Второй цикл не запускаем: если startLoop() уже назначил кадр прямо во время этого кадра,
    // новый запрос создал бы параллельную цепочку и сцена рисовалась бы дважды за кадр дисплея.
    if (state !== 'pause' && !raf) raf = requestAnimationFrame(frame);
  }
  function startLoop() {
    if (!raf && !destroyed && !document.hidden && state !== 'pause') {
      lastFrame = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }

  function restart() { session++; return begin(); }
  function showTitle() { session++; clearInput(); setState('title'); Player.pause(); }
  function toggleSfx(button) {
    sfxEnabled = !sfxEnabled;
    button.setAttribute('aria-pressed', String(sfxEnabled));
    try { localStorage.setItem('zg.pulse.sfx', sfxEnabled ? '1' : '0'); } catch {}
    if (!sfxEnabled) for (const voice of voices) { try { voice.stop(); } catch {} }
    else tone('good');
  }
  function updateAutoSpeedButton() {
    root.querySelector('[data-pg-action="auto-speed"]')?.setAttribute('aria-pressed', String(autoSpeedEnabled));
  }
  function applyAutomaticSpeed() {
    if (!autoSpeedEnabled || !Number.isFinite(chart?.recommendedSpeed)) return;
    // Значение согласовано с шагом ползунка: подпись, контрол и реальный тайминг не расходятся.
    noteSpeed = clamp(Math.round(chart.recommendedSpeed / .05) * .05, .7, 1.8);
    lookahead = 2.15 / noteSpeed;
    const slider = $(root, 'noteSpeed');
    if (slider) slider.value = String(noteSpeed);
    text('speed', `${noteSpeed.toFixed(2)}×`);
    updateHud();
  }
  function toggleAutoSpeed(button) {
    autoSpeedEnabled = !autoSpeedEnabled;
    button.setAttribute('aria-pressed', String(autoSpeedEnabled));
    try { localStorage.setItem('zg.pulse.autoSpeed', autoSpeedEnabled ? '1' : '0'); } catch {}
    if (autoSpeedEnabled) applyAutomaticSpeed();
    else {
      try { localStorage.setItem('zg.pulse.speed', String(noteSpeed)); } catch {}
      updateHud();
    }
  }

  function onClick(event) {
    const difficultyButton = event.target.closest('button[data-difficulty]');
    if (difficultyButton && root.contains(difficultyButton)) { chooseDifficulty(difficultyButton.dataset.difficulty); return; }
    const button = event.target.closest('[data-pg-action]');
    if (!button || !root.contains(button)) return;
    const action = button.dataset.pgAction;
    if (action === 'start') begin();
    else if (action === 'restart') restart();
    else if (action === 'resume') resume();
    else if (action === 'pause') state === 'pause' ? resume() : pause();
    else if (action === 'overdrive') activateOverdrive();
    else if (action === 'title') showTitle();
    else if (action === 'music') App.navigate('wave');
    else if (action === 'calibrate') openCalibration();
    else if (action.startsWith('calibration-') && action !== 'calibration-tap') calibrator.handle(action);
    else if (action === 'auto-speed') toggleAutoSpeed(button);
    else if (action === 'sfx') toggleSfx(button);
  }

  function eventClock(event) {
    const current = clock();
    const stamp = Number(event?.timeStamp);
    const queued = (performance.now() - stamp) / 1000;
    // Событие возникло раньше обработчика: возвращаем его на аудиочасы, если задержка
    // реальна и коротка. Синтетические события с нулевым временем остаются на текущем времени.
    return Number.isFinite(queued) && queued > 0 && queued < .25 ? current - queued : current;
  }
  function onCalibrationPointer(event) {
    if (state !== 'calibrate' || !event.target.closest('[data-pg-action="calibration-tap"]')) return;
    event.preventDefault(); event.stopImmediatePropagation();
    calibrator.tap(event.timeStamp);
  }

  function onKeyDown(event) {
    if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable]')) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (state === 'calibrate') {
      event.preventDefault(); event.stopImmediatePropagation();
      calibrator.keyDown(event);
      return;
    }
    const lane = laneCodes.indexOf(event.code);
    if (lane < 0 && !['KeyC', 'KeyP', 'Escape', 'Enter', 'Space'].includes(event.code)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (event.repeat) return;
    if (event.code === 'KeyC') { openCalibration(); return; }
    if (event.code === 'KeyP' || event.code === 'Escape') { state === 'pause' ? resume() : pause(); return; }
    if (event.code === 'Enter') {
      if (state === 'title') begin(); else if (state === 'pause') resume(); else if (state === 'result') restart();
      return;
    }
    if (event.code === 'Space') {
      if (state === 'play') activateOverdrive();
      else if (state === 'title') begin(); else if (state === 'pause') resume(); else if (state === 'result') restart();
      return;
    }
    if (lane >= 0) { root.querySelector(`[data-lane="${lane}"]`)?.classList.add('pressed'); press(lane, eventClock(event)); }
  }
  function onKeyUp(event) {
    const lane = laneCodes.indexOf(event.code);
    if (lane < 0) return;
    event.preventDefault(); event.stopImmediatePropagation();
    root.querySelector(`[data-lane="${lane}"]`)?.classList.remove('pressed'); release(lane, eventClock(event));
  }

  let laneCleanups = [];
  function bindLaneButtons() {
    laneCleanups.forEach((cleanup) => cleanup());
    laneCleanups = [];
    root.style.setProperty('--lane-count', laneCount);
    root.querySelector('.sync-controls').innerHTML = `${laneNames.map((key, i) => `<button data-lane="${i}" style="--lane-color:${COLORS[i]}" aria-label="Дорожка ${key}"><kbd>${key}</kbd><span>ДОРОЖКА ${i + 1}</span></button>`).join('')}<button class="pulse-overdrive" data-pg-action="overdrive" title="Активировать Overdrive (Пробел)"><kbd>SPACE</kbd><span>OVERDRIVE</span></button><button class="pulse-pause" data-pg-action="pause" title="Пауза (P)">${icon('pause')}<span class="pulse-pause-label">Пауза</span></button>`;
    for (const button of root.querySelectorAll('[data-lane]')) {
      const lane = Number(button.dataset.lane);
      const down = (event) => { if (state !== 'play') return; event.preventDefault(); button.setPointerCapture(event.pointerId); pointerLanes.set(event.pointerId, lane); button.classList.add('pressed'); press(lane, eventClock(event)); };
      const up = (event) => { if (pointerLanes.get(event.pointerId) !== lane) return; pointerLanes.delete(event.pointerId); button.classList.remove('pressed'); release(lane, eventClock(event)); };
      button.addEventListener('pointerdown', down); button.addEventListener('pointerup', up); button.addEventListener('pointercancel', up);
      laneCleanups.push(() => { button.removeEventListener('pointerdown', down); button.removeEventListener('pointerup', up); button.removeEventListener('pointercancel', up); });
    }
    renderStatic();
  }
  function chooseDifficulty(id) {
    if (!DIFFICULTIES[id] || id === difficulty) return;
    // Кнопки доступны только между выступлениями; программная смена в тестах
    // корректно останавливает текущий отсчёт и не оставляет старый анализ в фоне.
    if (!['title', 'result'].includes(state)) Player.pause();
    difficulty = id;
    try { localStorage.setItem('zg.pulse.difficulty', id); } catch {}
    session++;
    chart = null; notes = []; chartPromise = null;
    applyDifficulty(id);
    bindLaneButtons(); clearInput(); resetStats(); updateTrack(); resize(true); setState('title');
  }

  function onTrackEvent() {
    const id = String(Player.current?.id || '');
    if (id === activeTrackId && ['prepare', 'countdown'].includes(state)) { updateTrack(); return; }
    activeTrackId = id;
    session++;
    chart = null; notes = []; chartPromise = null;
    resetStats(); updateTrack(); setState('title');
  }
  function onStateEvent() {
    if (Player.audio.ended && state === 'play') { finish(true); return; }
    if (!Player.playing && state === 'play') pause(false);
  }
  function onSeekEvent() {
    if (!['play', 'pause'].includes(state)) return;
    clearInput();
    score = combo = maxCombo = judged = quality = perfect = great = good = misses = hits = holds = holdTicks = 0;
    energy = 0; overdriveUntil = 0; overdriveCapacity = 0;
    for (const note of notes) { note.state = note.time < rawTime() - .12 ? 'skipped' : 'pending'; note.judgement = null; note.ticks = 0; }
    noteCursor = 0;
    updateHud();
  }
  function onVisibility() {
    if (document.hidden) {
      if (['play', 'countdown'].includes(state)) pause(true);
      cancelAnimationFrame(raf); raf = 0;
    } else { startLoop(); }
  }
  function onCalibrationInput(event) { calibration = clamp(Number(event.target.value) || 0, -200, 200); text('offset', `${calibration} мс`); }
  function onCalibrationChange() { try { localStorage.setItem('zg.pulse.offset', String(calibration)); } catch {} }
  function onSpeedInput(event) {
    // Любая ручная настройка важнее рекомендации и запоминается как ручной режим.
    if (autoSpeedEnabled) {
      autoSpeedEnabled = false;
      updateAutoSpeedButton();
      try { localStorage.setItem('zg.pulse.autoSpeed', '0'); } catch {}
    }
    noteSpeed = clamp(Number(event.target.value) || 1.1, .7, 1.8);
    lookahead = 2.15 / noteSpeed;
    text('speed', `${noteSpeed.toFixed(2)}×`);
    updateHud();
  }
  function onSpeedChange() { try { localStorage.setItem('zg.pulse.speed', String(noteSpeed)); } catch {} }

  root.addEventListener('click', onClick);
  overlay.addEventListener('pointerdown', onCalibrationPointer);
  window.addEventListener('keydown', onKeyDown, true); window.addEventListener('keyup', onKeyUp, true);
  document.addEventListener('visibilitychange', onVisibility);
  Player.events.addEventListener('track', onTrackEvent); Player.events.addEventListener('state', onStateEvent); Player.events.addEventListener('seek', onSeekEvent);
  $(root, 'calibration').addEventListener('input', onCalibrationInput); $(root, 'calibration').addEventListener('change', onCalibrationChange);
  $(root, 'noteSpeed').addEventListener('input', onSpeedInput); $(root, 'noteSpeed').addEventListener('change', onSpeedChange);
  bindLaneButtons(); updateTrack(); resize(true); setState('title');
  if (Player.current && Player.audio.src) prepare().catch(() => {});

  const api = {
    get state() { return state; },
    setDifficulty: chooseDifficulty,
    start: begin, restart, pause, resume, finish,
    resetFixture() { resetStats(); Player.seek(0); },
    hit: (lane, time) => press(Number(lane), time),
    release,
    activateOverdrive,
    openCalibration,
    calibrationTap: (time) => calibrator.tap(Number(time)),
    finishCalibration: () => calibrator.finish(),
    async perfectNext() {
      const note = nextNote();
      if (!note) return false;
      Player.seek(Math.max(0, note.time - .06));
      await wait(75);
      const hit = press(note.lane);
      if (note.duration) { await wait((note.duration + .18) * 1000); release(note.lane); }
      return hit;
    },
    inject(lane = 0, time = rawTime(), duration = 0, overdrive = false) {
      const note = { id: Math.max(0, ...notes.map((n) => n.id)) + 1, lane: clamp(Number(lane) || 0, 0, laneCount - 1), time: Number(time), duration: Number(duration) || 0, overdrive: Boolean(overdrive), state: 'pending', judgement: null };
      notes.push(note); notes.sort((a, b) => a.time - b.time); noteCursor = 0; return note.id;
    },
    chargeOverdrive(value = 100) { energy = clamp(Number(value) || 0, 0, 100); updateHud(); },
    progress: () => ({ ...progress, clears: [...progress.clears], eighty: [...progress.eighty] }),
    metrics: () => ({
      state, result: root.dataset.result || null, fps, score: Math.round(score), combo, maxCombo, energy, accuracy: accuracy(), judged, perfect, great, good, hits, misses, holds, holdTicks,
      pending: notes.filter((n) => n.state === 'pending').length, holding: notes.filter((n) => n.state === 'holding').length, skipped: notes.filter((n) => n.state === 'skipped').length,
      activeHolds: activeHolds.size, chartNotes: notes.length, onsets: chart?.onsets || 0,
      method: chart?.method || null, bpm: chart?.bpm || null, inferred: chart?.inferred || 0,
      period: chart?.period || null, beatPhase: chart?.beatPhase || 0, holds: chart?.holds || 0, toneHolds: chart?.toneHolds || 0, overdriveNotes: chart?.overdrive || 0, overdrivePhrases: chart?.overdrivePhrases || 0,
      laneSpread: chart?.laneSpread || [], sections: chart?.sections || 0, calibration, noteSpeed, autoSpeed: autoSpeedEnabled, recommendedSpeed: chart?.recommendedSpeed || null, voiceSegments: chart?.voiceSegments || 0, sfxEnabled, trackTime: rawTime(), judgedTime: clock(), lastJudge, lastOffset,
      difficulty, laneCount, outputLatency: outputLatency(), overdriveUntil, overdriveActivations, stars: starCount(), multiplier: multiplier(), baseMultiplier: baseMultiplier(), scoreScale: 1,
      hitWindows: { ...HIT_WINDOWS }, lookahead, drawAvg: drawCount ? drawTotal / drawCount : 0, drawMax, drawCount, staticBuilds, noteCursor, fireworks: fireworks.length,
      nextNote: nextNote() ? { ...nextNote() } : null, playing: Player.playing, calibrationMode: calibrator.metrics(),
      targetFps: targetFrameRate(), stage3dReady: Boolean(stage3d), stage3dInitMs, stage3dStats: stage3d?.stats() || null,
    }),
  };
  window.__pulseTest = api;
  return {
    ...api,
    destroy() {
      if (destroyed) return;
      destroyed = true; session++;
      cancelAnimationFrame(raf); cancelAnimationFrame(resizeRaf); resizeObserver.disconnect(); analyzer.destroy(); calibrator.destroy(); clearInput(); clearTimeout(ghostTimer); clearTimeout(dimTimer);
      stage3d?.dispose(); stage3dCanvas.remove();
      window.removeEventListener('zg:window-resizing', onWindowResizing);
      root.removeEventListener('click', onClick);
      overlay.removeEventListener('pointerdown', onCalibrationPointer);
      window.removeEventListener('keydown', onKeyDown, true); window.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('visibilitychange', onVisibility);
      Player.events.removeEventListener('track', onTrackEvent); Player.events.removeEventListener('state', onStateEvent); Player.events.removeEventListener('seek', onSeekEvent);
      $(root, 'calibration').removeEventListener('input', onCalibrationInput); $(root, 'calibration').removeEventListener('change', onCalibrationChange);
      $(root, 'noteSpeed').removeEventListener('input', onSpeedInput); $(root, 'noteSpeed').removeEventListener('change', onSpeedChange);
      laneCleanups.forEach((cleanup) => cleanup());
      for (const voice of voices) { voice.onended = null; try { voice.stop(); } catch {} try { voice.disconnect(); } catch {} }
      voices.clear();
      if (window.__pulseTest === api) delete window.__pulseTest;
    },
  };
}
