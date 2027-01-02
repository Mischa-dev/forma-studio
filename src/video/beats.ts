import { type Doc, type Item, type Source, type Keyframe, nano, lane, round } from '../suite/model'
import { sourceItem } from '../suite/media'
import { frame } from './timeline'
import type { Rhythm } from '../warp'

export type Analysis = Rhythm & { start: number; seconds: number }
export type BeatMode = 'Tempo' | 'Accents' | 'Markers'
export type Plan = {
  from: number
  to: number
  mode: BeatMode
  bpm: number
  every: number
  phase: number
  hits?: number[]
}
export type Montage = {
  sources: Source[]
  motion: boolean
  style: 'Cut' | 'Dissolve' | 'Wipe' | 'Iris' | 'Slide'
  markers: boolean
  fit: 'cover' | 'contain'
}
export const limit = 360

export function detectRhythm(buffer: AudioBuffer, preferred: number, signal: AbortSignal) {
  const mono = new Float32Array(buffer.length)
  for (let j = 0; j < buffer.numberOfChannels; j++) {
    const channel = buffer.getChannelData(j)
    for (let n = 0; n < channel.length; n++) mono[n] += channel[n] / buffer.numberOfChannels
  }
  return new Promise<Rhythm>((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./rhythm.worker.ts', import.meta.url), { type: 'module' })
    const abort = () => {
      stop()
      reject(signal.reason)
    }
    function stop() {
      worker.terminate()
      signal.removeEventListener('abort', abort)
    }
    worker.onmessage = (e) => {
      stop()
      resolve(e.data)
    }
    worker.onerror = () => {
      stop()
      reject(Error('Beat analysis could not start. Use the tempo or markers.'))
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.postMessage({ mono, rate: buffer.sampleRate, preferred }, [mono.buffer])
  })
}
// Hits are returned in descending strength. Find a recurring attack phase
// instead of starting the grid at a leading pickup or at the loudest note.
export function phaseOf(hits: number[], bpm: number) {
  if (!hits.length) return 0
  const beat = 60 / bpm
  const distance = (t: number) => t - Math.round(t / beat) * beat
  const width = Math.min(0.04, beat * 0.16)
  let best = 0,
    maximum = -1
  const strong = hits.slice(0, 120)
  for (const point of strong) {
    let score = 0
    for (let j = 0; j < strong.length; j++) {
      const d = distance(strong[j] - point) / width
      score += Math.exp(-0.5 * d * d) / (1 + 0.025 * j)
    }
    if (score > maximum) {
      best = distance(point)
      maximum = score
    }
  }
  return Math.abs(best) < 0.011 ? 0 : round(best, 4)
}
export function cutsFor(d: Doc, p: Plan) {
  const { from, to, mode, every, bpm, phase, hits } = p
  if (!(bpm >= 20 && bpm <= 400 && every > 0) || from < 0 || to <= from || to > 86400) return []
  const min = 0.99999 / d.fps,
    start = frame(from, d.fps),
    last = frame(to, d.fps)
  if (last - start < min) return []
  const points = [start]
  const gap = (every * 60) / bpm
  const add = (n: number, space = min) => {
    const t = frame(n, d.fps)
    if (t - points.at(-1)! >= Math.max(space, min) && last - t >= Math.max(min, space * 0.3)) points.push(t)
  }
  if (mode === 'Tempo') {
    const t = from + phase
    const offset = Math.floor((from - t) / gap)
    for (let k = offset; t + gap * k < to && points.length <= limit; k++)
      add(t + gap * k, Math.min(0.12, gap * 0.34))
  } else if (mode === 'Markers') {
    for (const m of d.markers.slice().sort((a, b) => a.at - b.at)) add(m.at)
  } else {
    const chosen = [start, last]
    // Place the strongest attacks first, observing the selected minimum spacing.
    for (const h of hits || []) {
      const t = frame(h + phase, d.fps)
      if (t > start && t < last && chosen.every((v) => Math.abs(t - v) >= Math.max(min, gap - 0.5 / d.fps)))
        chosen.push(t)
    }
    for (const t of chosen.sort((a, b) => a - b)) add(t)
  }
  return [...points, last]
}
function beatMarkers(d: Doc, times: number[]) {
  const markers = d.markers.slice()
  times.slice(0, -1).forEach((at, k) => {
    if (!markers.some((m) => Math.abs(m.at - at) < 0.5 / d.fps))
      markers.push({ id: nano(), name: 'Cut ' + String(k + 1).padStart(2, '0'), at, color: '#beee7d' })
  })
  return markers.sort((a, b) => a.at - b.at)
}
export function assemble(d: Doc, times: number[], bpm: number, cfg: Montage) {
  const { sources, style, motion, fit } = cfg
  if (times.length <= 1 || times.length - 1 > limit)
    throw Error('Choose between 1 and ' + limit + ' shots. Increase the beat spacing or shorten the range.')
  const markers = cfg.markers ? beatMarkers(d, times) : d.markers
  if (markers.length > 2000) throw Error('This sequence can hold up to 2,000 markers.')
  if (!sources.length) return { ...d, bpm, markers }
  if (d.lanes.length >= 64 || d.items.length + times.length - 1 > 3000)
    throw Error('This would exceed 64 tracks or 3,000 clips.')
  const l = lane('picture', 'Beat cut', '#67cfbd'),
    lanes = d.lanes.slice()
  const at = lanes.findIndex((v) => v.type === 'picture')
  lanes.splice(at < 0 ? 0 : at, 0, l)
  const items: Item[] = []
  const cursor = new Map<string, number>()
  for (let k = 0; k < times.length - 1; k++) {
    const src = sources[k % sources.length]
    if (!d.sources.includes(src) || !src.width)
      throw Error('Choose a picture or movie from the current media bin.')
    const start = times[k],
      length = times[k + 1] - start
    const transition =
      style === 'Cut' || !k
        ? 'none'
        : style === 'Dissolve'
          ? 'fade'
          : (style.toLowerCase() as 'wipe' | 'slide' | 'iris')
    const fadeIn = transition === 'none' ? 0 : Math.min(0.3, length * 0.3, (start - times[k - 1]) * 0.3)
    const tail =
      style === 'Cut' || k + 2 >= times.length
        ? 0
        : Math.min(0.3, length * 0.3, (times[k + 2] - times[k + 1]) * 0.3)
    const duration = length + tail
    const speed = src.duration ? Math.min(1, src.duration / duration) : 1
    if (speed < 0.05) throw Error('“' + src.name + '” is too short for this cut. Choose a faster rhythm.')
    let offset = cursor.get(src.id) || 0
    if (!src.duration || offset + duration * speed > src.duration) offset = 0
    cursor.set(src.id, offset + duration * speed)
    const key = (at: number, scale: number): Keyframe => ({
      id: nano(),
      at,
      ease: 'linear',
      values: { scale },
    })
    const keys = motion ? [key(0, k % 2 ? 1.17 : 1), key(duration, k % 2 ? 1 : 1.17)] : undefined
    items.push(
      sourceItem(src, d, {
        lane: l.id,
        w: d.width,
        h: d.height,
        fit,
        name: ('Shot ' + String(k + 1).padStart(2, '0') + ' · ' + src.name).slice(0, 256),
        muted: true,
        start,
        duration,
        offset,
        speed,
        ...(speed === 1 ? {} : { holdPitch: true }),
        transitionIn: transition,
        fadeIn,
        keys,
      }),
    )
  }
  return { ...d, bpm, items: [...d.items, ...items], lanes, markers }
}
