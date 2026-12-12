import workletUrl from './pitch.worklet.ts?worker&url'
import type { Tuning } from './tuning'

export type LivePitch = { pitch: number; target: number }

export async function startMonitor(
  settings: Tuning,
  level: number,
  onPitch: (data: LivePitch) => void,
  disconnected: () => void,
  signal: AbortSignal,
) {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined')
    throw new Error('Monitoring needs HTTPS or localhost and a browser with AudioWorklet.')
  const ctx = new AudioContext({ latencyHint: 'interactive' })
  let stream: MediaStream | undefined
  let node: AudioWorkletNode | undefined
  function close() {
    stream?.getTracks().forEach((track) => track.stop())
    node?.port.close()
    if (ctx.state !== 'closed') void ctx.close()
    signal.removeEventListener('abort', close)
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    await ctx.resume()
    await ctx.audioWorklet.addModule(workletUrl)
    signal.throwIfAborted()
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    })
    signal.throwIfAborted()
    const input = ctx.createMediaStreamSource(stream)
    const effect = (node = new AudioWorkletNode(ctx, 'forma-pitch', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { ...settings, overrides: undefined },
    }))
    effect.port.onmessage = (event) => onPitch(event.data)
    const gain = ctx.createGain()
    gain.gain.value = 0
    function setLevel(volume: number) {
      gain.gain.setTargetAtTime(Math.max(0, Math.min(0.5, volume)), ctx.currentTime, 0.01)
    }
    function update(next: Tuning, volume: number) {
      effect.port.postMessage({ ...next, overrides: undefined })
      setLevel(volume)
    }
    setLevel(level)
    input.connect(effect).connect(gain).connect(ctx.destination)
    for (const track of stream.getTracks()) track.onended = disconnected
    effect.onprocessorerror = disconnected
    return update
  } catch (error) {
    close()
    throw error
  }
}
