import { masterWav } from '../mastering'
import { startMic } from '../microphone'
import { stored } from '../stemImport/song'
import captureUrl from './capture.worklet.ts?worker&url'
import { estimatedDelay, inputSettings, longest, setInput } from './input'
import { choose, cut, loudest, type Piece, type Sound } from './take'

const prepared = new WeakMap<BaseAudioContext, Promise<void>>()

/** Open the chosen input, or the usual one if it has been unplugged. */
export async function openInput(device = inputSettings().device) {
  if (!navigator.mediaDevices?.getUserMedia)
    throw new Error('Microphone recording requires HTTPS or localhost and a supported browser.')
  const ask = (deviceId?: string) =>
    navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 2 },
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
    })
  const stream = await ask(device || undefined).catch((e) => {
    if (device && (e?.name === 'OverconstrainedError' || e?.name === 'NotFoundError')) return ask()
    throw e
  })
  const label = stream.getAudioTracks()[0]?.label || ''
  if (label !== inputSettings().label) setInput({ label })
  return stream
}
/** Whether another input had to stand in for the chosen one, and its name. */
export function standIn(stream: MediaStream) {
  const track = stream.getAudioTracks()[0],
    used = track?.getSettings().deviceId,
    { device } = inputSettings()
  return device && used && used !== device ? track.label || 'the default input' : undefined
}
export const closeInput = (stream?: MediaStream) => stream?.getTracks().forEach((t) => t.stop())

/** Every sample of an input from now on, stamped with the context's own clock. */
export async function listen(ctx: AudioContext, stream: MediaStream, heard?: (piece: Piece) => void) {
  if (!prepared.has(ctx)) {
    const loading = ctx.audioWorklet.addModule(captureUrl)
    loading.catch(() => prepared.delete(ctx))
    prepared.set(ctx, loading)
  }
  await prepared.get(ctx)
  const source = ctx.createMediaStreamSource(stream)
  const node = new AudioWorkletNode(ctx, 'forma-capture', { numberOfInputs: 1, numberOfOutputs: 1 })
  const pieces: Piece[] = []
  let waiting: (() => void) | undefined
  const last = () => {
    const p = pieces.at(-1)
    return p ? p.from + p.left.length : 0
  }
  node.port.onmessage = ({ data }) => {
    pieces.push(data)
    heard?.(data)
    waiting?.()
  }
  // It adds no sound, but a browser only runs what is connected to the way out.
  source.connect(node).connect(ctx.destination)
  return {
    pieces,
    /** Wait until everything before this moment has arrived. */
    async until(time: number) {
      const frame = Math.round(time * ctx.sampleRate)
      const limit = performance.now() + Math.max(0, time - ctx.currentTime) * 1000 + 1000
      while (last() < frame && performance.now() < limit && ctx.state === 'running')
        await new Promise<void>((done) => {
          const timer = setTimeout(done, 100)
          waiting = () => {
            clearTimeout(timer)
            done()
          }
        })
    },
    close() {
      node.port.onmessage = null
      node.port.postMessage('stop')
      source.disconnect()
      node.disconnect()
    },
  }
}
function flac({ left, right, rate }: Sound) {
  return new Promise<Blob>((resolve, reject) => {
    const worker = new Worker(new URL('./encode.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      worker.terminate()
      resolve(new Blob([data], { type: 'audio/flac' }))
    }
    worker.onerror = () => {
      worker.terminate()
      reject(Error('The recording couldn’t be saved as a file. Close other tabs and try again.'))
    }
    worker.postMessage({ left, right, rate, mono: left === right })
  })
}
/** Larger, but it needs no help from anything else. */
const wav = ({ left, right, rate }: Sound) =>
  masterWav(
    { length: left.length, sampleRate: rate, numberOfChannels: 2, getChannelData: (n) => (n ? right : left) as Float32Array<ArrayBuffer> },
    { bits: 32 },
  )

export type MicTake = Awaited<ReturnType<typeof recordMic>>
/** Record the chosen input on the song's own clock, so a take lands where it was heard. */
export async function recordMic(ctx: AudioContext, lost: () => void) {
  const stream = await openInput()
  const track = stream.getAudioTracks()[0]
  const settings = inputSettings()
  const instead = standIn(stream)
  const round = () => settings.delays[track?.label || ''] ?? estimatedDelay(ctx, stream)
  const ended = () => lost()
  track?.addEventListener('ended', ended)
  const close = () => {
    track?.removeEventListener('ended', ended)
    closeInput(stream)
  }
  let input: Awaited<ReturnType<typeof listen>>
  try {
    input = await listen(ctx, stream)
  } catch {
    // Some browsers can't join a microphone to sound that runs at another rate.
    close()
    const old = await startMic(192000, settings.device)
    return {
      instead,
      start: () => old.start(),
      cancel: () => old.cancel(),
      async stop(_from: number, _to: number, late: number) {
        return { file: await old.stop(), skip: late + estimatedDelay(ctx), clipped: false }
      },
    }
  }
  return {
    instead,
    start() {},
    cancel() {
      input.close()
      close()
    },
    /** What was sung to the song between two moments, `late` seconds behind its clock. */
    async stop(from: number, to: number, late: number, compact: boolean, room: number) {
      const delay = late + Math.min(longest, round())
      try {
        await input.until(to + delay)
      } finally {
        input.close()
        close()
      }
      const rate = ctx.sampleRate
      const all = cut(input.pieces, Math.round((from + delay) * rate), Math.round((to + delay) * rate))
      const kept = choose(all.left, all.right, settings.channels)
      if (!kept.left.length) throw Error('No audio captured. Try another take.')
      const sound = { ...kept, rate }
      const small = () => import('./small').then((m) => m.opus(sound))
      // Whatever goes wrong here, the take itself must not be lost.
      const whole = () => flac(sound).catch(() => wav(sound))
      let file = compact ? await small().catch(whole) : await whole()
      // Takes without loss are large. Once a song holds a lot of them, keep smaller copies.
      if (!compact && stored(file.size) > room) file = await small().catch(() => file)
      return { file, skip: 0, clipped: loudest(kept.left, kept.right) >= 0.999 }
    },
  }
}
