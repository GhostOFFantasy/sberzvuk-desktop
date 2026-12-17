import { bandCurves4 } from './rhythm-analysis.js';
self.onmessage = (event) => {
  try {
    const data = event.data || {};
    const channels = (data.channels || []).map((buffer) => new Float32Array(buffer));
    const decoded = {
      numberOfChannels: channels.length, sampleRate: data.sampleRate,
      duration: data.duration, length: channels[0] ? channels[0].length : 0,
      getChannelData: (index) => channels[index],
    };
    const analysis = bandCurves4(decoded, (value, label) => self.postMessage({ type: 'progress', value, label }));
    analysis.src = data.src || '';
    self.postMessage({ type: 'result', analysis }, [...analysis.bands.map((band) => band.buffer), analysis.flux.buffer]);
  } catch (error) { self.postMessage({ type: 'error', message: error && error.message || String(error) }); }
};
