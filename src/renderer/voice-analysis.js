import { PitchDetector } from './vendor/pitchy.js';

/* Офлайн-анализ протяжного тона для «Синхронизации». Это не ML-разделение голоса:
   Pitchy определяет высоту, а stereo center помогает отличить голос от широких инструментов. */
const FRAME = 1024;
const HOP = 256;
const wait = () => new Promise((resolve) => setTimeout(resolve, 0));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
function pitchValues(pitches, start, end, minimum) {
  return pitches.slice(start, end + 1).filter((value) => Number.isFinite(value) && value >= minimum && value <= 900);
}

export async function analyzeVoice(signal, rate, progress = () => {}) {
  const { mid, side } = signal;
  const detector = PitchDetector.forFloat32Array(FRAME);
  const frame = new Float32Array(FRAME);
  const times = [];
  const pitches = [];
  const clarity = [];
  const energy = [];
  const scores = [];
  for (let at = 0, index = 0; at + FRAME <= mid.length; at += HOP, index++) {
    frame.set(mid.subarray(at, at + FRAME));
    const [pitch, confidence] = detector.findPitch(frame, rate);
    let sumMid = 0;
    let sumSide = 0;
    for (let i = 0; i < FRAME; i++) {
      sumMid += frame[i] * frame[i];
      sumSide += side[at + i] * side[at + i];
    }
    const rmsMid = Math.sqrt(sumMid / FRAME);
    const rmsSide = Math.sqrt(sumSide / FRAME);
    const center = 1 / (1 + Math.exp(-Math.log((rmsMid + 1e-6) / (rmsSide + 1e-6)) * .8));
    times.push(at / rate);
    pitches.push(pitch);
    clarity.push(confidence);
    energy.push(rmsMid);
    scores.push(confidence * center);
    if (index && index % 600 === 0) {
      progress(clamp(at / mid.length, 0, 1), 'Анализирую вокал и протяжные ноты');
      await wait();
    }
  }
  if (!times.length) return { segments: [], frameMs: HOP / rate * 1000 };
  const sortedEnergy = [...energy].sort((a, b) => a - b);
  const energyGate = Math.max(1e-5, sortedEnergy[Math.floor(sortedEnergy.length * .2)] * .8);
  const medianEnergy = sortedEnergy[Math.floor(sortedEnergy.length * .5)] || 1;
  const step = HOP / rate;
  const maxGapFrames = Math.max(1, Math.round(.18 / step));

  function buildSegments(kind) {
    const voicePass = kind === 'voice';
    const minimumPitch = voicePass ? 75 : 40;
    // У голоса спады center полезны как границы слогов. Для широкой гитары center
    // намеренно не требуется, а нижний диапазон включает низкий строй.
    const mask = pitches.map((pitch, index) => pitch >= minimumPitch && pitch <= 900
      && clarity[index] >= .45 && energy[index] >= energyGate && (!voicePass || scores[index] >= .03));
    const ranges = [];
    let start = -1;
    let last = -1;
    const finish = (end) => {
      if (start < 0 || end < start) return;
      if ((end - start + 1) * step >= .10) ranges.push({ start, end });
      start = -1;
    };
    for (let index = 0; index < mask.length; index++) {
      if (!mask[index]) continue;
      if (start >= 0 && index - last - 1 > maxGapFrames) { finish(last); start = index; }
      else if (start < 0) start = index;
      last = index;
    }
    finish(last);

    const segments = [];
    const pushRange = (range) => {
      const duration = times[range.end] - times[range.start] + step;
      if (duration < .08) return;
      const values = pitchValues(pitches, range.start, range.end, minimumPitch);
      const pitch = median(values);
      if (!pitch) return;
      const count = range.end - range.start + 1;
      const meanScore = scores.slice(range.start, range.end + 1).reduce((sum, value) => sum + value, 0) / count;
      const meanClarity = clarity.slice(range.start, range.end + 1).reduce((sum, value) => sum + value, 0) / count;
      const meanEnergy = energy.slice(range.start, range.end + 1).reduce((sum, value) => sum + value, 0) / count;
      const stability = median(values.map((value) => Math.abs(12 * Math.log2(value / pitch))));
      const hold = voicePass
        ? duration >= .34 && meanScore >= .08 && meanClarity >= .58 && stability <= .9
        : duration >= .46 && meanClarity >= .64 && stability <= .62 && meanEnergy >= medianEnergy * .55;
      // Неголосовой проход возвращает только настоящие удержания, не тысячи тональных кадров.
      if (!voicePass && !hold) return;
      segments.push({
        start: times[range.start], end: times[range.end] + step, duration, pitch,
        score: meanScore, clarity: meanClarity, stability, energy: meanEnergy / medianEnergy,
        voice: voicePass, tone: !voicePass, hold,
      });
    };
    for (const range of ranges) {
      let partStart = range.start;
      // Для голоса выброс помогает найти границу слога; для гитары опора остаётся
      // в рабочем диапазоне, чтобы искажённый тембр не дробил устойчивую ноту.
      const pitchMedian = (from, to) => voicePass
        ? median(pitches.slice(from, to + 1).filter((value) => Number.isFinite(value) && value > 0))
        : median(pitchValues(pitches, from, to, minimumPitch));
      let reference = pitchMedian(range.start, Math.min(range.end, range.start + 2));
      let changedFrames = 0;
      for (let index = range.start + 1; index <= range.end; index++) {
        const pitch = pitches[index];
        // Даже вышедший за рабочий диапазон тон может быть границей слога;
        // в медиану высоты он не попадёт, но делить фразу всё же должен.
        if (!Number.isFinite(pitch) || pitch <= 0 || !reference) continue;
        const distance = Math.abs(12 * Math.log2(pitch / reference));
        changedFrames = distance > 1.35 ? changedFrames + 1 : 0;
        if (changedFrames >= 2) {
          const splitAt = index - 1;
          if (splitAt > partStart) pushRange({ start: partStart, end: splitAt - 1 });
          partStart = splitAt;
          reference = pitchMedian(partStart, Math.min(range.end, partStart + 2));
          changedFrames = 0;
        }
      }
      if (partStart <= range.end) pushRange({ start: partStart, end: range.end });
    }
    return segments;
  }

  const voices = buildSegments('voice');
  voices.sort((a, b) => a.start - b.start);
  // Короткий тон внутри серии соседних слогов — часть быстрой речи, а не удержание.
  for (let index = 0; index < voices.length; index++) {
    const segment = voices[index];
    if (!segment.hold || segment.duration >= .46) continue;
    const previous = voices[index - 1];
    const next = voices[index + 1];
    const nearPrevious = previous && previous.duration < .5 && segment.start - previous.end <= .16;
    const nearNext = next && next.duration < .5 && next.start - segment.end <= .16;
    if (nearPrevious || nearNext) segment.hold = false;
  }
  const tones = buildSegments('tone').filter((tone) => !voices.some((voice) => {
    if (!voice.hold) return false;
    const overlap = Math.min(tone.end, voice.end) - Math.max(tone.start, voice.start);
    return overlap > Math.min(.12, tone.duration * .25);
  }));
  return { segments: [...voices, ...tones].sort((a, b) => a.start - b.start), frameMs: step * 1000 };
}
