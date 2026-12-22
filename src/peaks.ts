// Use the peak of either channel so even a hard-panned recording is visible.
export function getPeaks(
  buffer: Pick<AudioBuffer, 'length' | 'duration' | 'numberOfChannels' | 'getChannelData'>,
) {
  const bins = Math.min(buffer.length, 65536, Math.max(256, Math.ceil(buffer.duration * 128)))
  const step = buffer.length / bins
  let max = 0
  const peaks = new Array<number>(bins).fill(0)
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const samples = buffer.getChannelData(ch)
    for (let bin = 0; bin < bins; bin++) {
      const stop = bin + 1 === bins ? samples.length : Math.floor((bin + 1) * step)
      let peak = peaks[bin]
      for (let i = Math.floor(bin * step); i < stop; i++) {
        peak = Math.max(peak, Math.abs(samples[i]))
      }
      peaks[bin] = peak
      max = Math.max(peak, max)
    }
  }
  return max ? peaks.map((v) => Math.round((v / max) * 1000) / 1000) : peaks
}
