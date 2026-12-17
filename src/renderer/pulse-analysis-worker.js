import { analyzeAudioData } from './rhythm-chart.js';

self.onmessage = async (event) => {
  try {
    const data = event.data;
    const channels = data.channels.map((buffer) => new Float32Array(buffer));
    const decoded = {
      numberOfChannels: channels.length,
      sampleRate: data.sampleRate,
      duration: data.duration,
      length: channels[0]?.length || 0,
      getChannelData: (index) => channels[index],
    };
    const chart = await analyzeAudioData(decoded, data.track, (value, label) => {
      self.postMessage({ type: 'progress', value, label });
    }, data.difficulty);
    self.postMessage({ type: 'result', chart });
  } catch (error) {
    self.postMessage({ type: 'error', message: error?.message || String(error) });
  }
};
