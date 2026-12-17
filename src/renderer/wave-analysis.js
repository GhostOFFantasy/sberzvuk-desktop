/* «Стеклянная волна» — анализ звука.
   Игра показывает только то, что реально есть в песне: уровень нижней полосы (волна)
   и резкие подъёмы верхней полосы (искры). Здесь нет ни нот, ни инструментов, ни сетки долей:
   всё, что попадёт на экран, — это числа, посчитанные из декодированного звука. */

export const ANALYSIS_VERSION = 4;
export const SAMPLE_RATE = 11025;
export const FFT_SIZE = 512;
export const HOP = 128;
export const LOW_HZ = 150;
export const HIGH_HZ = 2000;
export const MAX_HZ = 5000;
/* Кадр анализа: окно 46 мс, шаг 11,6 мс. Время кадра — начало окна. */
export const FRAME_MS = (HOP / SAMPLE_RATE) * 1000;
/* Окно анализа заходит на звук раньше, чем он начался: измеренная задержка на синтетической
   дорожке — 37 мс (разброс ±7 мс на шести разных формах удара). Прибавляем её к времени искры. */
export const SPARK_LEAD_MS = 37;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** Моно-сигнал нужной частоты: анализ не зависит от числа каналов. */
export function mixDown(decoded, rate = SAMPLE_RATE) {
  const channels = [];
  for (let index = 0; index < decoded.numberOfChannels; index++) channels.push(decoded.getChannelData(index));
  if (!channels.length) return new Float32Array(0);
  const ratio = decoded.sampleRate / rate;
  const length = Math.max(1, Math.ceil(decoded.duration * rate));
  const signal = new Float32Array(length);
  const last = Math.max(0, decoded.length - 1);
  for (let index = 0; index < length; index++) {
    const position = index * ratio;
    const left = Math.min(last, Math.floor(position));
    const right = Math.min(last, left + 1);
    const fraction = position - left;
    let sum = 0;
    for (const channel of channels) sum += channel[left] + (channel[right] - channel[left]) * fraction;
    signal[index] = sum / channels.length;
  }
  return signal;
}

/** Уровни нижней и верхней полос в децибелах, по кадрам. */
export function bandCurves(decoded, progress = () => {}) {
  const signal = mixDown(decoded, SAMPLE_RATE);
  const size = FFT_SIZE;
  const hop = HOP;
  const bins = size / 2;
  const frames = Math.max(0, Math.floor((signal.length - size) / hop));
  const low = new Float32Array(frames);
  const mid = new Float32Array(frames);
  const high = new Float32Array(frames);
  const flux = new Float32Array(frames);
  const previous = new Float32Array(bins);

  const rev = new Uint16Array(size);
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    rev[i] = j;
  }
  const cos = new Float32Array(size / 2);
  const sin = new Float32Array(size / 2);
  for (let k = 0; k < size / 2; k++) {
    cos[k] = Math.cos((2 * Math.PI * k) / size);
    sin[k] = Math.sin((2 * Math.PI * k) / size);
  }
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
  const re = new Float32Array(size);
  const im = new Float32Array(size);

  for (let f = 0; f < frames; f++) {
    const start = f * hop;
    for (let i = 0; i < size; i++) { re[i] = signal[start + i] * window[i]; im[i] = 0; }
    for (let i = 0; i < size; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= size; len <<= 1) {
      const half = len >> 1;
      const step = size / len;
      for (let i = 0; i < size; i += len) {
        for (let k = 0; k < half; k++) {
          const c = cos[k * step];
          const s = sin[k * step];
          const a = i + k;
          const b = a + half;
          const tr = re[b] * c - im[b] * s;
          const ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
    let lowSum = 0;
    let midSum = 0;
    let highSum = 0;
    let attack = 0;
    for (let k = 2; k < bins; k++) {
      const hz = (k * SAMPLE_RATE) / size;
      if (hz > MAX_HZ) break;
      const magnitude = Math.hypot(re[k], im[k]) / size;
      const difference = Math.max(0, magnitude - previous[k]);
      previous[k] = magnitude;
      /* Сила атак: насколько резко вырос звук в этом кадре. Тёмные звуки весят чуть больше. */
      attack += difference * (hz < 190 ? 1.35 : hz > 1800 ? 0.78 : 1);
      if (hz < LOW_HZ) lowSum += magnitude;
      else if (hz >= HIGH_HZ) highSum += magnitude;
      else midSum += magnitude;
    }
    low[f] = 20 * Math.log10(Math.max(lowSum, 1e-7));
    mid[f] = 20 * Math.log10(Math.max(midSum, 1e-7));
    high[f] = 20 * Math.log10(Math.max(highSum, 1e-7));
    flux[f] = attack;
    if (f % 2000 === 0) progress(frames ? f / frames : 1, 'Считаем полосы частот');
  }
  progress(1, 'Полосы готовы');
  return { version: ANALYSIS_VERSION, duration: decoded.duration, frameMs: FRAME_MS, frames, low, mid, high, flux };
}

/**
 * Искры — моменты, когда верхняя полоса резко выросла.
 * Правило целиком описывается параметрами и записывается в итог игры.
 * Время искры — начало подъёма, а не кадр, где подъём уже набрал порог.
 */
export function findSparks(highDb, { threshold = 6, minLevel = 12, floorFrames = 8, minGapMs = 90, frameMs = FRAME_MS } = {}) {
  const frames = highDb.length;
  if (frames < floorFrames + 2) return [];
  const sorted = Float32Array.from(highDb).sort();
  const median = sorted[Math.floor(frames * 0.5)];
  const floorLevel = median - minLevel;
  const minGap = Math.max(1, Math.round(minGapMs / frameMs));
  const found = [];
  for (let f = floorFrames; f < frames; f++) {
    let floor = Infinity;
    for (let k = 1; k <= floorFrames; k++) {
      const value = highDb[f - k];
      if (value < floor) floor = value;
    }
    const rise = highDb[f] - floor;
    if (rise < threshold || highDb[f] < floorLevel) continue;
    let start = f;
    while (start > 0 && highDb[start - 1] > floor + 1.5) start--;
    found.push({ frame: f, start, rise, time: (start * frameMs + SPARK_LEAD_MS) / 1000 });
  }
  const merged = [];
  for (const spark of found) {
    const last = merged[merged.length - 1];
    if (last && spark.start - last.start < minGap) {
      if (spark.rise > last.rise) merged[merged.length - 1] = spark;
    } else merged.push(spark);
  }
  return merged;
}

/** Сглаживание кривой для экрана: сырая кривая слишком рябит. */
export function smoothCurve(curve, radius = 2) {
  const out = new Float32Array(curve.length);
  for (let i = 0; i < curve.length; i++) {
    let sum = 0;
    let count = 0;
    for (let k = -radius; k <= radius; k++) {
      const index = i + k;
      if (index < 0 || index >= curve.length) continue;
      sum += curve[index];
      count++;
    }
    out[i] = sum / count;
  }
  return out;
}

/** Границы шкалы в децибелах: по ним кривая раскладывается на высоту экрана. */
export function curveRange(curve, lowShare = 0.06, highShare = 0.98) {
  if (!curve.length) return { min: -60, max: -20 };
  const sorted = Float32Array.from(curve).sort();
  const min = sorted[Math.floor(sorted.length * lowShare)];
  const max = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * highShare))];
  return { min, max: max > min ? max : min + 1e-9 };
}

export function packAnalysis(analysis) {
  const round = (array) => Array.from(array, (value) => Math.round(value * 10) / 10);
  return {
    version: analysis.version,
    src: analysis.src || '',
    duration: analysis.duration,
    frameMs: analysis.frameMs,
    frames: analysis.frames,
    low: round(analysis.low),
    mid: round(analysis.mid || []),
    high: round(analysis.high),
    flux: Array.from(analysis.flux || [], (value) => Math.round(value * 1e5) / 1e5),
    at: Date.now(),
  };
}

export function unpackAnalysis(packed) {
  if (!packed || packed.version !== ANALYSIS_VERSION || !Array.isArray(packed.low) || !Array.isArray(packed.high)) return null;
  if (packed.low.length !== packed.frames || packed.high.length !== packed.frames) return null;
  if (!Array.isArray(packed.flux) || packed.flux.length !== packed.frames) return null;
  if (!Array.isArray(packed.mid) || packed.mid.length !== packed.frames) return null;
  return {
    version: packed.version,
    src: packed.src || '',
    duration: packed.duration,
    frameMs: packed.frameMs,
    frames: packed.frames,
    low: Float32Array.from(packed.low),
    mid: Float32Array.from(packed.mid),
    high: Float32Array.from(packed.high),
    flux: Float32Array.from(packed.flux),
  };
}

/** Чтение потока целиком: обычный запрос отдаёт только начало файла. */
export async function fetchAll(src, progress = () => {}) {
  const chunks = [];
  let start = 0;
  let total = 0;
  const step = 2097152;
  for (let part = 0; part < 160; part++) {
    const response = await fetch(src, { headers: { Range: 'bytes=' + start + '-' + (start + step - 1) } });
    if (!response.ok) throw new Error('Аудиопоток недоступен (' + response.status + ')');
    const range = response.headers.get('Content-Range');
    const match = range && range.match(/bytes\s+(\d+)-(\d+)\/(\d+)/i);
    const data = new Uint8Array(await response.arrayBuffer());
    if (!data.length) break;
    chunks.push(data);
    start += data.length;
    if (match) total = Number(match[3]);
    progress(total ? Math.min(1, start / total) : 0, 'Читаем аудиопоток');
    if ((total && start >= total) || response.status === 200 || data.length < step) break;
  }
  if (start < 1024) throw new Error('Пустой аудиопоток');
  const bytes = new Uint8Array(start);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

export { clamp };
