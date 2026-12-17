import { bandCurves } from './wave-analysis.js';

self.onmessage = (event) => {
  try {
    const data = event.data || {};
    const channels = (data.channels || []).map((buffer) => new Float32Array(buffer));
    const decoded = {
      numberOfChannels: channels.length,
      sampleRate: data.sampleRate,
      duration: data.duration,
      length: channels[0] ? channels[0].length : 0,
      getChannelData: (index) => channels[index],
    };
    const analysis = bandCurves(decoded, (value, label) => self.postMessage({ type: 'progress', value, label }));
    analysis.src = data.src || '';
    self.postMessage({ type: 'result', analysis }, [analysis.low.buffer, analysis.mid.buffer, analysis.high.buffer, analysis.flux.buffer]);
  } catch (error) {
    self.postMessage({ type: 'error', message: (error && error.message) || String(error) });
  }
};
