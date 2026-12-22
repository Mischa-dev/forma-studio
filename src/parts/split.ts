import { makeFolder, setFolder } from '../folders'
import { clamp, uid, type Clip, type Project, type Track } from '../model'
import { sourceBuffer } from '../audioBuffers'
import { repaired } from '../repair/cache'
import { tunedBuffer } from '../tuneCache'
import { sourceClock } from '../drumHits'
import { loopCore } from '../regionLoops'
import { songLimits } from '../songLimits'
import { makeTrack } from '../music'
import { asDataUrl } from '../media'
import { partNames, rate, type Part } from './separate'

export type Job = { left: Float32Array; right: Float32Array; model: string }
export type SplitPart = { file: Uint8Array<ArrayBuffer>; gain: number; share: number; peaks: number[] }
export type Hearing = { whole: Float32Array; chords: Float32Array; bass: Float32Array }
export type Split = { files: Record<Part, SplitPart>; heard: Hearing }
export type FromSplitter = { progress: number } | { error: string } | Split
export const partLabels: Record<Part, string> = {
  vocals: 'Vocals',
  drums: 'Drums',
  bass: 'Bass',
  rest: 'Everything else',
}
export const longest = 8 * 60
/** A part this faint is only a trace of the others. */
export const audible = (part: SplitPart) => part.share > 0.0008

/** What the region plays, at the rate the network listens at. */
export async function regionSound(p: Project, region: Clip) {
  const clip = loopCore(region)
  const seconds = sourceClock(p, clip).seconds(clip.duration)
  if (seconds > longest) throw Error('Choose a section under 8 minutes. Use Split to shorten this one.')
  const decoder = new OfflineAudioContext(2, 1, rate)
  const source = await repaired(await sourceBuffer(decoder, clip.audio!), clip.repair)
  let buffer = await tunedBuffer(decoder, source, clip.tuning)
  const offset = clip.offset || 0
  const length = Math.max(1, Math.round(Math.min(seconds, buffer.duration - offset) * rate))
  let from = Math.round(offset * rate)
  if (buffer.sampleRate !== rate) {
    const context = new OfflineAudioContext(2, length, rate)
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(context.destination)
    source.start(0, offset)
    buffer = await context.startRendering()
    from = 0
  }
  const side = (n: number) =>
    buffer.getChannelData(Math.min(n, buffer.numberOfChannels - 1)).slice(from, from + length)
  return { left: side(0), right: side(1), rate }
}

/** Run the splitter in an isolated page where the browser allows one, otherwise in a plain worker. */
export async function split(
  sound: { left: Float32Array; right: Float32Array },
  progress: (done: number) => void,
  signal: AbortSignal,
): Promise<Split> {
  const { default: workerUrl } = await import('./split.worker?worker&url')
  return new Promise((resolve, reject) => {
    const job: Job = { ...sound, model: new URL('/models/scnet.onnx', location.origin).href }
    const frame = document.createElement('iframe')
    let worker: Worker | undefined,
      started = false
    const done = () => {
      clearTimeout(timer)
      removeEventListener('message', fromFrame)
      signal.removeEventListener('abort', cancel)
      worker?.terminate()
      frame.remove()
    }
    const cancel = () => {
      done()
      reject(signal.reason)
    }
    const hear = (data: FromSplitter) => {
      if ('progress' in data) return progress(data.progress)
      done()
      if ('error' in data)
        reject(
          Error(data.error || 'This recording couldn’t be split. Try a shorter section, or reload the page.'),
        )
      else resolve(data)
    }
    const alone = () => {
      if (started) return
      started = true
      frame.remove()
      worker = new Worker(workerUrl, { type: 'module' })
      worker.onmessage = ({ data }) => hear(data)
      worker.onerror = () => hear({ error: '' })
      worker.postMessage(job, [job.left.buffer, job.right.buffer])
    }
    const fromFrame = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== location.origin) return
      if (!('ready' in event.data)) return hear(event.data)
      if (started) return
      if (!event.data.ready) return alone()
      started = true
      frame.contentWindow!.postMessage(
        { worker: new URL(workerUrl, location.href).href, job },
        location.origin,
        [job.left.buffer, job.right.buffer],
      )
    }
    const timer = setTimeout(alone, 5000)
    addEventListener('message', fromFrame)
    signal.addEventListener('abort', cancel)
    if (signal.aborted) return cancel()
    frame.hidden = true
    frame.src = '/models/split.html'
    document.body.append(frame)
  })
}

/** Put each part on its own track under the original, which stays but is muted. */
export async function addParts(p: Project, trackId: string, clipId: string, result: Split, wanted: Part[]) {
  const names = partNames.filter((n) => wanted.includes(n) && audible(result.files[n]))
  if (!names.length) throw Error('Nothing could be heard in the parts you chose. Try the others.')
  const audio = await Promise.all(
    names.map((n) => asDataUrl(new Blob([result.files[n].file], { type: 'audio/flac' }))),
  )
  const index = p.tracks.findIndex((t) => t.id === trackId),
    source = p.tracks[index],
    clip = source?.clips.find((c) => c.id === clipId)
  if (!clip) throw Error('The recording changed while it was being split. Try again.')
  if (p.tracks.length + names.length > songLimits.tracks)
    throw Error('This song has no room for more tracks. Remove some, then try again.')
  const tracks = names.map((name, i): Track => {
    const part = result.files[name]
    return {
      ...source,
      id: uid(),
      name: partLabels[name],
      color: makeTrack('audio', index + 1 + i).color,
      frozen: undefined,
      clips: [
        {
          ...clip,
          id: uid(),
          name: (partLabels[name] + ' · ' + clip.name).slice(0, 128),
          audio: audio[i],
          offset: 0,
          peaks: part.peaks,
          repair: undefined,
          tuning: undefined,
          muted: undefined,
          gain: clamp((clip.gain ?? 1) * part.gain, 0, 4),
        },
      ],
    }
  })
  const original = { ...source, clips: source.clips.map((c) => (c === clip ? { ...c, muted: true } : c)) }
  const next = {
    ...p,
    tracks: [...p.tracks.slice(0, index), original, ...tracks, ...p.tracks.slice(index + 1)],
  }
  // Folders don't nest, so parts of a track that is already in one stay beside it.
  if (source.folder || tracks.length < 2) return { project: next, tracks }
  const inFolder = makeFolder(
    next,
    tracks.map((t) => t.id),
  )
  const folder = inFolder.folders!.at(-1)!
  return {
    project: setFolder(inFolder, folder.id, { name: (source.name + ' parts').slice(0, 128) }),
    tracks: inFolder.tracks.filter((t) => t.folder === folder.id),
  }
}
