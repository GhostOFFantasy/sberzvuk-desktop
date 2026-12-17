import { analyzeVoice } from './voice-analysis.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const DIFFICULTIES = {
  easy: { label: 'Лёгкий', lanes: 4, density: .45, score: 1 },
  normal: { label: 'Средний', lanes: 4, density: .72, score: 1 },
  hard: { label: 'Сложный', lanes: 4, density: 1.35, score: 1 },
  expert: { label: 'Эксперт', lanes: 5, density: 1.75, score: 1 },
};
// Сложность меняет чарт и пятую дорожку, но не делает управление менее отзывчивым.
export const HIT_WINDOWS = Object.freeze({ perfect: .05, great: .09, good: .15 });

/* Готовые чарты хранятся между запусками: анализ скачивает и декодирует весь поток, а повторная
   игра того же трека должна стартовать сразу. Версия сбрасывает кэш при смене алгоритма. */
const STORE_PREFIX = 'zg.pulse.chart.v7.';
const STORE_LIMIT = 12;

function packChart(chart) {
  return {
    at: Date.now(),
    notes: chart.notes.map((n) => [n.lane, +n.time.toFixed(4), +n.duration.toFixed(3), +n.strength.toFixed(4), n.overdrive ? 1 : 0, n.chord ? 1 : 0]),
    bpm: chart.bpm, period: chart.period, beatPhase: chart.beatPhase, onsets: chart.onsets, inferred: chart.inferred,
    holds: chart.holds, overdrive: chart.overdrive, overdrivePhrases: chart.overdrivePhrases || 0, toneHolds: chart.toneHolds || 0, laneSpread: chart.laneSpread, sections: chart.sections,
    lanes: chart.lanes, lookahead: chart.lookahead, difficulty: chart.difficulty, scoreScale: chart.scoreScale,
    targetScore: chart.targetScore, duration: chart.duration, method: chart.method,
    recommendedSpeed: chart.recommendedSpeed, voiceSegments: chart.voiceSegments || 0,
  };
}

function unpackChart(packed) {
  if (!packed || !Array.isArray(packed.notes) || !packed.notes.length) return null;
  const notes = packed.notes.map((row, index) => ({
    id: index + 1, lane: row[0], time: row[1], duration: row[2], strength: row[3],
    overdrive: Boolean(row[4]), chord: Boolean(row[5]), state: 'pending', judgement: null, ticks: 0,
  }));
  return {
    notes, bpm: packed.bpm, period: packed.period, beatPhase: packed.beatPhase, onsets: packed.onsets, inferred: packed.inferred || 0,
    holds: packed.holds || 0, overdrive: packed.overdrive || 0, overdrivePhrases: packed.overdrivePhrases || 0, toneHolds: packed.toneHolds || 0, laneSpread: packed.laneSpread || [], sections: packed.sections || 0,
    windows: { ...HIT_WINDOWS }, lanes: packed.lanes, lookahead: packed.lookahead, difficulty: packed.difficulty,
    scoreScale: packed.scoreScale || 1, targetScore: packed.targetScore, duration: packed.duration, method: packed.method || 'spectral-flux',
    recommendedSpeed: packed.recommendedSpeed, voiceSegments: packed.voiceSegments || 0,
  };
}

function readStored(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? unpackChart(JSON.parse(raw)) : null;
  } catch { return null; }
}

function writeStored(key, chart) {
  try {
    localStorage.setItem(key, JSON.stringify(packChart(chart)));
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name || !name.startsWith(STORE_PREFIX)) continue;
      let at = 0;
      try { at = JSON.parse(localStorage.getItem(name))?.at || 0; } catch { at = 0; }
      keys.push([name, at]);
    }
    keys.sort((a, b) => a[1] - b[1]);
    for (const [name] of keys.slice(0, Math.max(0, keys.length - STORE_LIMIT))) localStorage.removeItem(name);
  } catch { /* кэш не обязателен: без него чарт просто пересчитается */ }
}

/* Чарт строится до старта. Спектральный поток отмечает атаки звука, а не громкость кадра. */
export class RhythmChart {
  constructor() {
    this.cache = new Map();
    this.pending = null;
    this.workerCancel = null;
  }

  async load(track, audio, progress = () => {}, difficulty = 'normal') {
    if (!track || !audio?.src) throw new Error('Сначала запустите музыкальный поток');
    if (typeof audio.dataset?.trackId === 'string' && audio.dataset.trackId !== String(track.id)) {
      throw new Error('Аудиопоток ещё переключается — повторите через мгновение');
    }
    const level = DIFFICULTIES[difficulty] ? difficulty : 'normal';
    const key = `${track.id}:${audio.src}:${level}`;
    if (this.cache.has(key)) return this.cache.get(key);
    if (this.pending?.key === key) return this.pending.promise;
    const storeKey = `${STORE_PREFIX}${track.id}.${level}`;
    let stored = readStored(storeKey);
    if (stored && Number.isFinite(audio.duration) && Number.isFinite(stored.duration)) {
      const tolerance = Math.max(1.5, audio.duration * .01);
      if (Math.abs(stored.duration - audio.duration) > tolerance) {
        // Раньше чужой поток мог сохраниться под ID нового трека. Такой кэш не используем.
        try { localStorage.removeItem(storeKey); } catch {}
        stored = null;
      }
    }
    if (stored) {
      this.cache.set(key, stored);
      if (this.cache.size > 4) this.cache.delete(this.cache.keys().next().value);
      progress(1, `${stored.notes.length} нот · ритм из кэша`);
      return stored;
    }
    const promise = this.analyze(track, audio.src, progress, level)
      .then((chart) => {
        this.cache.set(key, chart);
        if (this.cache.size > 4) this.cache.delete(this.cache.keys().next().value);
        writeStored(storeKey, chart);
        return chart;
      })
      .finally(() => { if (this.pending?.key === key) this.pending = null; });
    this.pending = { key, promise };
    return promise;
  }

  async analyze(track, src, progress, difficulty) {
    this.workerCancel?.();
    progress(.04, 'Читаю аудиопоток');
    const bytes = await fetchAll(src);
    progress(.22, 'Декодирую аудиопоток');
    const context = AudioFX.ctx || new AudioContext();
    const decoded = await context.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    if (typeof Worker === 'function') {
      let worker = null;
      let cancelWorker = null;
      try {
        worker = new Worker('./pulse-analysis-worker.js', { type: 'module' });
        const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) => new Float32Array(decoded.getChannelData(index)));
        const chart = await new Promise((resolve, reject) => {
          cancelWorker = () => {
            const error = new Error('Анализ остановлен');
            error.code = 'ABORT_ERR';
            reject(error);
            worker.terminate();
          };
          this.workerCancel = cancelWorker;
          worker.onmessage = (event) => {
            const data = event.data || {};
            if (data.type === 'progress') progress(data.value, data.label);
            else if (data.type === 'result') resolve(data.chart);
            else if (data.type === 'error') reject(new Error(data.message || 'Ошибка анализа'));
          };
          worker.onerror = (event) => reject(new Error(event.message || 'Worker анализа недоступен'));
          worker.postMessage({ channels, sampleRate: decoded.sampleRate, duration: decoded.duration, track, difficulty }, channels.map((channel) => channel.buffer));
        });
        return chart;
      } catch (error) {
        if (error?.code === 'ABORT_ERR') throw error;
        console.warn('Worker анализа недоступен, используется основной поток', error);
      } finally {
        if (this.workerCancel === cancelWorker) this.workerCancel = null;
        worker?.terminate();
      }
    }
    return analyzeAudioData(decoded, track, progress, difficulty);
  }

  destroy() {
    this.cache.clear();
    this.pending = null;
    this.workerCancel?.();
    this.workerCancel = null;
  }
}

// Общая часть анализа не зависит от media-элемента: её можно запускать и в Worker.
export async function analyzeAudioData(decoded, track, progress = () => {}, difficulty = 'normal') {
  const sampleRate = 11025;
  progress(.36, 'Микширую и уменьшаю сигнал');
  const signal = mixDown(decoded, sampleRate);
  progress(.48, 'Строю спектральную карту');
  const features = spectralFlux(signal.mid, sampleRate);
  progress(.7, 'Анализирую вокал и удержания');
  const voice = await analyzeVoice(signal, sampleRate, (value, label) => progress(.7 + value * .18, label));
  progress(.9, 'Размечаю ноты и удержания');
  const chart = makeChart(features, track, decoded.duration, difficulty, voice);
  chart.method = 'spectral-flux-tonal-v2';
  chart.duration = decoded.duration;
  chart.voiceSegments = voice.segments.filter((segment) => segment.voice).length;
  progress(1, `${chart.notes.length} нот · ритм готов`);
  return chart;
}

async function fetchAll(src) {
  const chunks = [];
  let start = 0;
  let total = 0;
  for (let part = 0; part < 128; part++) {
    const response = await fetch(src, { headers: { Range: `bytes=${start}-${start + 2097151}` } });
    if (!response.ok) throw new Error(`Аудиопоток недоступен (${response.status})`);
    const range = response.headers.get('Content-Range');
    const match = range?.match(/bytes\s+(\d+)-(\d+)\/(\d+)/i);
    const data = new Uint8Array(await response.arrayBuffer());
    if (!data.length) break;
    chunks.push(data);
    start += data.length;
    if (match) total = Number(match[3]);
    if ((total && start >= total) || response.status === 200 || data.length < 2097152) break;
  }
  const bytes = new Uint8Array(start);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  if (bytes.length < 1024) throw new Error('Пустой аудиопоток');
  return bytes;
}

function mixDown(decoded, targetRate) {
  const channels = [];
  for (let index = 0; index < decoded.numberOfChannels; index++) channels.push(decoded.getChannelData(index));
  const ratio = decoded.sampleRate / targetRate;
  const mid = new Float32Array(Math.max(1, Math.ceil(decoded.duration * targetRate)));
  const side = new Float32Array(mid.length);
  for (let index = 0; index < mid.length; index++) {
    const position = index * ratio;
    const left = Math.floor(position);
    const right = Math.min(decoded.length - 1, left + 1);
    const fraction = position - left;
    const values = channels.map((channel) => channel[left] + (channel[right] - channel[left]) * fraction);
    mid[index] = values.reduce((sum, value) => sum + value, 0) / values.length;
    side[index] = values.length > 1 ? (values[0] - values[1]) / 2 : 0;
  }
  return { mid, side };
}

function spectralFlux(signal, rate) {
  const size = 512;
  const hop = 128;
  const bins = size / 2;
  const rev = new Uint16Array(size);
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    rev[i] = j;
  }
  const cos = new Float32Array(bins);
  const sin = new Float32Array(bins);
  const window = new Float32Array(size);
  for (let i = 0; i < bins; i++) { cos[i] = Math.cos(-2 * Math.PI * i / size); sin[i] = Math.sin(-2 * Math.PI * i / size); }
  for (let i = 0; i < size; i++) window[i] = .5 - .5 * Math.cos(2 * Math.PI * i / (size - 1));
  const count = Math.max(1, Math.floor((signal.length - size) / hop));
  const flux = new Float32Array(count);
  const bass = new Float32Array(count);
  const treble = new Float32Array(count);
  const centroid = new Float32Array(count);
  const level = new Float32Array(count);
  const bandLow = new Float32Array(count);
  const bandMid = new Float32Array(count);
  const bandHigh = new Float32Array(count);
  const real = new Float32Array(size);
  const imag = new Float32Array(size);
  const previous = new Float32Array(bins);
  const current = new Float32Array(bins);
  for (let frame = 0; frame < count; frame++) {
    const at = frame * hop;
    for (let i = 0; i < size; i++) { real[i] = signal[at + i] * window[i]; imag[i] = 0; }
    for (let i = 0; i < size; i++) {
      const j = rev[i];
      if (j <= i) continue;
      let t = real[i]; real[i] = real[j]; real[j] = t;
      t = imag[i]; imag[i] = imag[j]; imag[j] = t;
    }
    for (let length = 2; length <= size; length <<= 1) {
      const half = length >> 1;
      const step = size / length;
      for (let i = 0; i < size; i += length) {
        for (let j = 0; j < half; j++) {
          const k = j * step;
          const a = i + j;
          const b = a + half;
          const tr = real[b] * cos[k] - imag[b] * sin[k];
          const ti = real[b] * sin[k] + imag[b] * cos[k];
          real[b] = real[a] - tr; imag[b] = imag[a] - ti;
          real[a] += tr; imag[a] += ti;
        }
      }
    }
    let positive = 0;
    let low = 0;
    let high = 0;
    let weighted = 0;
    let energy = 0;
    let kick = 0;
    let body = 0;
    let air = 0;
    for (let k = 2; k < bins; k++) {
      const hz = k * rate / size;
      if (hz > 5000) break;
      const magnitude = Math.hypot(real[k], imag[k]) / size;
      current[k] = magnitude;
      const difference = Math.max(0, magnitude - previous[k]);
      positive += difference * (hz < 190 ? 1.35 : hz > 1800 ? .78 : 1);
      if (hz < 190) low += difference;
      if (hz > 1800) high += magnitude;
      // Полосы для дорожек: бочка и бас, середина (вокал, гитара), верх (хэты, тарелки).
      if (hz < 150) kick += difference;
      else if (hz < 2000) body += difference;
      else air += difference;
      weighted += hz * magnitude;
      energy += magnitude;
    }
    flux[frame] = positive;
    bass[frame] = low;
    treble[frame] = high;
    centroid[frame] = energy ? weighted / energy : 0;
    level[frame] = energy;
    bandLow[frame] = kick;
    bandMid[frame] = body;
    bandHigh[frame] = air;
    previous.set(current);
  }
  return { flux, bass, treble, centroid, level, bandLow, bandMid, bandHigh, hop, size, rate };
}

function median(values, fallback = .5) {
  if (!values.length) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/* Фаза сетки долей: сдвиг, при котором сильные атаки ближе всего к долям. */
function gridPhase(onsets, period, averageStrength) {
  if (!(period > 0) || !onsets.length) return 0;
  const strong = onsets.filter((onset) => onset.strength >= averageStrength);
  if (!strong.length) return 0;
  const steps = 48;
  let best = 0;
  let bestCost = Infinity;
  for (let i = 0; i < steps; i++) {
    const phase = (period * i) / steps;
    let cost = 0;
    for (const onset of strong) {
      const rest = (((onset.time - phase) % period) + period) % period;
      cost += Math.min(rest, period - rest);
    }
    if (cost < bestCost) { bestCost = cost; best = phase; }
  }
  return best;
}

/* Период доли: медиана интервалов, уточнённая кратными кандидатами. Берём тот, на котором сильные
   атаки лучше всего ложатся на сетку; при близких оценках — более длинный, то есть четверти, а не восьмые. */
function estimatePeriod(onsets, averageStrength) {
  const intervals = [];
  for (let i = 1; i < onsets.length; i++) {
    const interval = onsets[i].time - onsets[i - 1].time;
    if (interval >= .12 && interval <= 1.2) intervals.push(interval);
  }
  const base = median(intervals, .5);
  if (!(base > 0)) return .5;
  const strong = onsets.filter((onset) => onset.strength >= averageStrength);
  if (!strong.length) return clamp(base, .24, 1.05);
  const candidates = new Set();
  for (let k = 1; k <= 8; k++) { candidates.add(base * k); candidates.add(base / k); }
  let best = clamp(base, .24, 1.05);
  let bestScore = -1;
  for (const candidate of candidates) {
    if (!(candidate >= .24 && candidate <= 1.05)) continue;
    // Каждый кандидат получает свою фазу: иначе правильная сетка может проиграть
    // просто потому, что первая сильная атака находится не на нулевой секунде.
    const phase = gridPhase(strong, candidate, 0);
    const tolerance = Math.min(.045, candidate * .14);
    let aligned = 0;
    for (const onset of strong) {
      const rest = (((onset.time - phase) % candidate) + candidate) % candidate;
      if (Math.min(rest, candidate - rest) <= tolerance) aligned++;
    }
    const score = aligned / strong.length;
    if (score > bestScore + .02) { bestScore = score; best = candidate; }
    else if (Math.abs(score - bestScore) <= .02) {
      // При равной точности не уходим в двойной/тройной период: ближайший к медиане
      // интервал сохраняет естественную плотность и не дарит длинной сетке победу.
      const currentDistance = Math.abs(Math.log(best / base));
      const nextDistance = Math.abs(Math.log(candidate / base));
      if (nextDistance < currentDistance - 1e-6) best = candidate;
    }
  }
  return best;
}

// Ограничиваем слабые атаки в каждом музыкальном окне, а не по всей песне сразу.
// Базовая плотность сохраняет читаемость, а уверенная серия вокальных слогов
// временно расширяет бюджет. Удержания и тональные начала не выбрасываются.
function densityBudget(onsets, period, difficultyId) {
  const baseRate = { easy: 1.05, normal: 1.75, hard: 2.55, expert: 3.75 }[difficultyId] || 1.75;
  const burstRate = { easy: 1.45, normal: 2.65, hard: 4.4, expert: 6.2 }[difficultyId] || 2.65;
  const windowSize = Math.max(1.2, period * 4);
  const windows = new Map();
  for (const onset of onsets) {
    const key = Math.floor(onset.time / windowSize);
    const list = windows.get(key) || [];
    list.push(onset);
    windows.set(key, list);
  }
  const selected = [];
  for (const list of windows.values()) {
    const mandatory = list.filter((onset) => onset.voiceDuration > 0);
    const preferred = list.filter((onset) => !(onset.voiceDuration > 0) && onset.voiceStart)
      .sort((a, b) => b.strength - a.strength);
    const baseAllowed = Math.max(1, Math.ceil(windowSize * baseRate));
    const burstAllowed = Math.max(baseAllowed, Math.ceil(windowSize * burstRate));
    const allowed = clamp(baseAllowed + Math.max(0, preferred.length - 1), baseAllowed, burstAllowed);
    const rest = list.filter((onset) => !(onset.voiceDuration > 0) && !onset.voiceStart)
      .sort((a, b) => (b.strength * (b.voice ? 1.35 : 1)) - (a.strength * (a.voice ? 1.35 : 1)));
    selected.push(...mandatory);
    selected.push(...preferred.slice(0, Math.max(0, allowed - mandatory.length)));
    const occupied = mandatory.length + Math.min(preferred.length, Math.max(0, allowed - mandatory.length));
    selected.push(...rest.slice(0, Math.max(0, allowed - occupied)));
  }
  return selected.sort((a, b) => a.time - b.time);
}

function makeChart(features, track, duration, difficultyId, voice = { segments: [] }) {
  const difficulty = DIFFICULTIES[difficultyId] || DIFFICULTIES.normal;
  const { flux, bass, treble, centroid, level, bandLow, bandMid, bandHigh, hop, size, rate } = features;
  const onsets = [];
  for (let i = 3; i < flux.length - 3; i++) {
    const value = flux[i];
    if (value <= 0 || value < flux[i - 1] || value < flux[i + 1]) continue;
    let mean = 0;
    let count = 0;
    for (let j = Math.max(0, i - 22); j < Math.min(flux.length, i + 10); j++) { mean += flux[j]; count++; }
    mean /= Math.max(1, count);
    let variance = 0;
    for (let j = Math.max(0, i - 22); j < Math.min(flux.length, i + 10); j++) variance += (flux[j] - mean) ** 2;
    const deviation = Math.sqrt(variance / Math.max(1, count));
    if (value < mean * 1.12 + deviation * .42 || value < .006) continue;
    const time = (i * hop + size * .5) / rate;
    const last = onsets[onsets.length - 1];
    if (last && time - last.time < .10) {
      if (value > last.strength) {
        last.time = time; last.strength = value; last.bass = bass[i]; last.treble = treble[i]; last.centroid = centroid[i];
        last.low = bandLow[i]; last.mid = bandMid[i]; last.high = bandHigh[i];
      }
      continue;
    }
    onsets.push({ time, strength: value, bass: bass[i], treble: treble[i], centroid: centroid[i], low: bandLow[i], mid: bandMid[i], high: bandHigh[i] });
  }
  const averageStrength = median(onsets.map((onset) => onset.strength), .02);
  let period = estimatePeriod(onsets, averageStrength);
  // Половинные и двойные доли не должны превращать игру в полусонный или неиграбельный чарт.
  // Нормализация отвечает за музыкальный пульс, а не за сдвиг конкретных атак.
  while (period < .3) period *= 2;
  while (period > .9) period /= 2;
  // Фаза сетки долей: по ней едут тактовые линии и к ней привязываются ноты.
  const beatPhase = gridPhase(onsets, period, averageStrength);
  const voiceSegments = Array.isArray(voice?.segments) ? voice.segments : [];
  const chartOnsets = onsets.map((onset) => ({ ...onset }));
  // Короткий уверенный голос становится обычной атакой. Протяжный неголосовой тон
  // тоже получает начало удержания, но не маскируется под вокал.
  for (const segment of voiceSegments) {
    const vocal = Boolean(segment.voice) && segment.score >= .08;
    const sustained = segment.hold && (vocal || segment.tone);
    if ((!vocal || segment.duration < .10) && !sustained) continue;
    const tone = Boolean(sustained && !vocal);
    let nearest = null;
    let distance = .09;
    for (const onset of chartOnsets) {
      const current = Math.abs(onset.time - segment.start);
      if (current < distance) { nearest = onset; distance = current; }
    }
    const strength = averageStrength * (1.3 + Math.max(segment.score, tone ? .45 : 0));
    if (nearest) {
      // Если атака уже распознана как голос, совпавший инструментальный кандидат
      // не продлевает её сам. Чистый инструментальный тон обрабатывается обычно.
      const acceptSustain = sustained && (vocal || !nearest.voice);
      nearest.voice ||= vocal;
      nearest.voiceStart ||= vocal;
      nearest.tone ||= tone && !nearest.voice;
      nearest.sustainStart ||= acceptSustain;
      nearest.voiceDuration = Math.max(nearest.voiceDuration || 0, acceptSustain ? segment.duration : 0);
      if (vocal || !nearest.pitch) nearest.pitch = segment.pitch;
      nearest.voiceConfidence = Math.max(nearest.voiceConfidence || 0, segment.score || 0);
      nearest.strength = Math.max(nearest.strength, strength);
    } else {
      chartOnsets.push({
        time: segment.start, strength,
        bass: 0, treble: 0, low: 0, mid: 1, high: 0, centroid: segment.pitch * 2,
        voice: vocal, voiceStart: vocal, tone, sustainStart: sustained,
        voiceDuration: sustained ? segment.duration : 0, pitch: segment.pitch, voiceConfidence: segment.score,
      });
    }
  }
  chartOnsets.sort((a, b) => a.time - b.time);
  const minGap = difficultyId === 'expert' ? .105 : difficultyId === 'hard' ? .14 : difficultyId === 'normal' ? .2 : .32;
  // Шаг сетки: лёгкий — доли, средний — полудоли, сложный и эксперт — четверти доли.
  const division = difficultyId === 'easy' ? 1 : difficultyId === 'normal' ? 2 : 4;
  const step = period / division;
  // Сетка помогает выбрать ритм, но не переписывает музыку. Микроснап ограничен 22 мс,
  // а сильная синкопированная атака сохраняет исходное время даже вне ближайшей доли.
  const grid = new Map();
  for (let onsetIndex = 0; onsetIndex < chartOnsets.length; onsetIndex++) {
    const onset = chartOnsets[onsetIndex];
    if (onset.time < 2.75 || onset.time > duration - .65) continue;
    // Внутри длинного голоса не остаётся случайных нажатий. Инструментальное
    // удержание обрабатывается иначе: ему нужна своя дорожка, но не тишина на всех остальных.
    const insideHold = voiceSegments.some((segment) => segment.hold && segment.voice && onset.time > segment.start + .085 && onset.time < segment.end - .01);
    if (insideHold && !onset.voiceStart) continue;
    const cell = Math.round((onset.time - beatPhase) / step);
    const snapped = beatPhase + cell * step;
    const distance = Math.abs(onset.time - snapped);
    const strongOffGrid = onset.voice || onset.tone || onset.strength >= averageStrength * 1.08;
    if (distance > step * .34 && !strongOffGrid) continue;
    const preserve = distance > Math.min(.022, step * .16);
    const key = preserve ? `raw:${onsetIndex}` : `grid:${cell}`;
    const current = grid.get(key);
    if (!current || onset.strength > current.strength) grid.set(key, { ...onset, time: preserve ? onset.time : snapped });
  }
  let cells = [...grid.values()].sort((a, b) => a.time - b.time);
  if (difficulty.density < 1 && cells.length > 4) {
    const target = Math.max(4, Math.ceil(cells.length * difficulty.density));
    cells = [...cells].sort((a, b) => b.strength - a.strength).slice(0, target).sort((a, b) => a.time - b.time);
  }
  let filled = [];
  const vocalGap = difficultyId === 'expert' ? .09 : difficultyId === 'hard' ? .115 : difficultyId === 'normal' ? .16 : .28;
  for (const onset of cells) {
    const last = filled[filled.length - 1];
    const requiredGap = onset.voice || last?.voice ? vocalGap : minGap;
    if (last && onset.time - last.time < requiredGap - 1e-6) {
      if (last.sustainStart && !onset.sustainStart) continue;
      const preferred = onset.sustainStart && !last.sustainStart || onset.voice && !last.voice;
      if (preferred || (onset.voice === last.voice && onset.strength > last.strength)) filled[filled.length - 1] = onset;
      continue;
    }
    filled.push(onset);
  }
  filled = densityBudget(filled, period, difficultyId);
  // После микроснапа повторно проверяем именно вокальные удержания.
  filled = filled.filter((onset) => !voiceSegments.some((segment) => segment.hold && segment.voice && onset.time > segment.start + .085 && onset.time < segment.end - .01 && !onset.voiceStart));
  // Секции песни: четыре такта на окно. В тихих секциях оставляем только сильные атаки —
  // так куплет и припев отличаются по плотности, а паузы не забиваются слабым шумом.
  const sectionSize = Math.max(2.4, period * 16);
  const sections = new Map();
  for (const onset of filled) {
    const key = Math.floor(onset.time / sectionSize);
    sections.set(key, (sections.get(key) || 0) + 1);
  }
  const averageCells = filled.length / Math.max(1, sections.size);
  const sectionDensity = (time) => (sections.get(Math.floor(time / sectionSize)) || 0) / Math.max(1, averageCells);
  const shaped = difficulty.density < 1
    ? filled.filter((onset) => sectionDensity(onset.time) >= .6 || onset.strength >= averageStrength * 1.1)
    : filled;
  let seed = 7919;
  for (const char of String(track.id)) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  const laneCount = difficulty.lanes;
  let previousLane = seed % laneCount;
  // Полосы нормализованы по своим медианам: без этого середина забирает почти всё.
  const medianLow = median(chartOnsets.map((onset) => onset.low), 1e-6) || 1e-6;
  const medianMid = median(chartOnsets.map((onset) => onset.mid), 1e-6) || 1e-6;
  const medianHigh = median(chartOnsets.map((onset) => onset.high), 1e-6) || 1e-6;
  const tonalPitches = chartOnsets.filter((onset) => (onset.voice || onset.tone) && onset.pitch > 0).map((onset) => onset.pitch);
  const pitchCenter = median(tonalPitches, 220) || 220;
  const notes = shaped.map((onset, index) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const next = shaped[index + 1];
    const gap = next ? next.time - onset.time : period;
    // Длительность удержания считаем после раздачи дорожек — она зависит от следующей ноты на той же дорожке.
    const duration = 0;
    const low = onset.low / medianLow;
    const mid = onset.mid / medianMid;
    const high = onset.high / medianHigh;
    const total = low + mid + high || 1;
    let lane;
    if ((onset.voice || onset.tone) && onset.pitch > 0) {
      // Голос и устойчивый инструмент движутся по музыкальным интервалам,
      // а не по случайному распределению.
      const semitones = 12 * Math.log2(onset.pitch / pitchCenter);
      lane = clamp(Math.round(semitones / 3) + Math.floor((laneCount - 1) / 2), 0, laneCount - 1);
    } else if (low / total > .5) lane = 0;
    else if (high / total > .5) lane = laneCount - 1;
    else lane = 1 + (Math.floor(onset.centroid / 700) + index) % (laneCount - 2);
    if (!onset.voice && !onset.tone && lane === previousLane && gap < .2 && index % 3 !== 0) lane = (lane + 1 + (index % (laneCount - 1))) % laneCount;
    previousLane = lane;
    return {
      id: index + 1, lane, time: onset.time, duration,
      strength: onset.strength, chord: false, overdrive: false,
      voice: Boolean(onset.voice), tone: Boolean(onset.tone), voiceDuration: onset.voiceDuration || 0,
      state: 'pending', judgement: null,
    };
  });
  // Страховка баланса: дорожка с долей меньше 12% простаивает, поэтому отдаём ей самые сильные
  // ноты самой загруженной дорожки.
  const spread = Array.from({ length: laneCount }, () => 0);
  for (const note of notes) spread[note.lane]++;
  const minimum = Math.max(1, Math.round(notes.length * .12));
  for (let lane = 0; lane < laneCount; lane++) {
    if (spread[lane] >= minimum) continue;
    const donor = spread.indexOf(Math.max(...spread));
    const moved = notes.filter((note) => note.lane === donor && !note.voice && !note.tone).sort((a, b) => b.strength - a.strength).slice(0, minimum - spread[lane]);
    for (const note of moved) note.lane = lane;
    spread[lane] += moved.length;
    spread[donor] -= moved.length;
  }
  // Удержание берётся из непрерывной voiced-фразы, а не из случайного падения уровня FFT.
  // Оно не перекрывает следующую ноту на той же дорожке и может длиться дольше двух секунд.
  const byLane = new Map();
  for (const note of notes) {
    const list = byLane.get(note.lane) || [];
    list.push(note);
    byLane.set(note.lane, list);
  }
  for (const list of byLane.values()) {
    for (let i = 0; i < list.length; i++) {
      const note = list[i];
      if (!(note.voiceDuration > 0)) continue;
      const next = list[i + 1];
      const limit = Math.min(3.8, Math.max(0, (next ? next.time - note.time : note.voiceDuration) - .06));
      if (limit >= .18) note.duration = clamp(Math.min(note.voiceDuration, limit), .18, 3.8);
    }
  }
  const expandedNotes = [];
  notes.forEach((note, index) => {
    expandedNotes.push(note);
    const chordEvery = difficultyId === 'expert' ? 6 : difficultyId === 'hard' ? 11 : 0;
    if (chordEvery && index % chordEvery === 2 && note.strength > averageStrength * .75 && !note.duration && sectionDensity(note.time) > 1.15) {
      expandedNotes.push({ ...note, lane: (note.lane + 1 + (index % (laneCount - 1))) % laneCount, strength: note.strength * .78, chord: true });
    }
  });
  // Удержание никогда не перекрывается на той же дорожке. Для голоса дополнительно
  // убираем случайные нажатия на всём протяжении фразы; для гитары оставляем другие дорожки.
  const finalNotes = expandedNotes.filter((note) => !expandedNotes.some((hold) => hold !== note && hold.duration > 0
    && (hold.voice || note.lane === hold.lane)
    && note.time > hold.time + .03 && note.time < hold.time + hold.duration - .01));
  finalNotes.forEach((note, index) => { note.id = index + 1; });
  // Светлые фразы распределяются по всей длительности, а внутри каждой зоны выбирается
  // самая плотная. Разметка идёт после фильтрации удержаний и аккордов, поэтому не исчезает.
  const overdriveWindow = Math.max(3.2, period * 8);
  const overdriveBuckets = new Map();
  for (const note of finalNotes) {
    const key = Math.floor(note.time / overdriveWindow);
    overdriveBuckets.set(key, (overdriveBuckets.get(key) || 0) + 1);
  }
  const overdriveEntries = [...overdriveBuckets.entries()].filter(([, count]) => count >= 3);
  const phraseTarget = clamp(Math.round(duration / 32), 4, 8);
  const picked = new Set();
  for (let zone = 0; zone < phraseTarget; zone++) {
    const from = duration * zone / phraseTarget;
    const to = duration * (zone + 1) / phraseTarget;
    const candidates = overdriveEntries.filter(([key]) => {
      const center = (key + .5) * overdriveWindow;
      return center >= from && center < to && !picked.has(key);
    }).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    if (candidates.length) picked.add(candidates[0][0]);
  }
  const overdriveUsed = new Map();
  for (const note of finalNotes) {
    const key = Math.floor(note.time / overdriveWindow);
    if (!picked.has(key)) continue;
    const count = overdriveUsed.get(key) || 0;
    if (count >= 6) continue;
    note.overdrive = true;
    overdriveUsed.set(key, count + 1);
  }
  const bpm = Math.round(60 / period);
  const notesPerSecond = finalNotes.length / Math.max(1, duration);
  const recommendedSpeed = clamp(1 + (notesPerSecond - 1.8) * .12 + (bpm - 120) / 550, .8, 1.6);
  return {
    notes: finalNotes, bpm, period, beatPhase, onsets: chartOnsets.length, inferred: 0,
    recommendedSpeed,
    holds: finalNotes.filter((n) => n.duration > 0).length,
    overdrive: finalNotes.filter((n) => n.overdrive).length,
    overdrivePhrases: picked.size,
    toneHolds: finalNotes.filter((n) => n.duration > 0 && n.tone).length,
    laneSpread: Array.from({ length: laneCount }, (_, lane) => finalNotes.filter((n) => n.lane === lane).length),
    sections: sections.size,
    windows: { ...HIT_WINDOWS }, lanes: laneCount, lookahead: 2.15,
    difficulty: difficultyId, scoreScale: 1,
    targetScore: finalNotes.reduce((total, note, index) => total
      + 1000 * Math.min(4, 1 + Math.floor((index + 1) / 10))
      + (note.duration ? 350 + note.duration * 300 + 300 : 0), 0),
  };
}
