import { errorText } from './explain'
import { useEffect, useState } from 'react'
import { sourceBuffer } from './audioBuffers'
import type { Clip } from './model'
import type { Rhythm } from './warp'

export function useRhythm(clip: Clip, seconds: number) {
  const [info, setInfo] = useState<Rhythm & { samples: number; short: boolean }>()
  const [error, setError] = useState('')
  useEffect(() => {
    let worker: Worker | undefined,
      closed = false
    setError('')
    setInfo(undefined)
    sourceBuffer(new OfflineAudioContext(1, 1, 44100), clip.audio!)
      .then((buffer) => {
        if (closed) return
        const rate = buffer.sampleRate
        const start = Math.round((clip.offset || 0) * rate)
        const end = Math.min(buffer.length, start + Math.round(seconds * rate))
        const samples = buffer.length * buffer.numberOfChannels
        if (end <= start) throw new Error('This region contains no audio.')
        if ((end - start) * buffer.numberOfChannels > 64_000_000)
          throw new Error('Choose a shorter section for transient analysis.')
        // Warm up the detector from just before the audible edge, in playback order.
        const lead = Math.min(clip.reverse ? buffer.length - end : start, Math.round(rate * 0.06))
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => {
          const signal = buffer
            .getChannelData(i)
            .slice(clip.reverse ? start : start - lead, clip.reverse ? end + lead : end)
          return clip.reverse ? signal.reverse() : signal
        })
        worker = new Worker(new URL('./rhythm.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }) => {
          if (!closed) setInfo({ ...data, samples, short: end - start + 1 < seconds * rate })
          worker?.terminate()
        }
        worker.onerror = () => {
          if (!closed) setError('Could not analyze transients.')
          worker?.terminate()
        }
        worker.postMessage(
          { channels, rate, preferred: clip.sourceBpm, lead },
          channels.map((channel) => channel.buffer),
        )
      })
      .catch((e) => {
        if (!closed) setError(errorText(e, 'Could not analyze this audio.'))
      })
    return () => {
      closed = true
      worker?.terminate()
    }
  }, [clip.audio, clip.reverse, clip.offset, clip.sourceBpm, seconds])
  return { info, error }
}
