// Lets a report record what Forma itself is playing. Nothing is recorded
// until the reporter presses the button, and only until they press Stop.
type Source = { ctx: AudioContext; node: AudioNode }
let source: Source | undefined
const waiting = new Set<() => void>()

/** Called by a workspace once its final output exists. Returns a cleanup. */
export function shareSound(ctx: AudioContext, node: AudioNode) {
  const mine = (source = { ctx, node })
  for (const start of [...waiting]) start()
  return () => {
    if (source === mine) source = undefined
  }
}

// Chrome counts the moments when audio could not be computed in time. A
// recording taken inside the graph can sound clean even when the speakers
// crackled, so the count travels with the report. Older versions of Chrome
// use the second set of names, and other browsers have neither.
type Stats = {
  underrunEvents?: number
  underrunDuration?: number
  fallbackFramesEvents?: number
  fallbackFramesDuration?: number
}
function dropouts(ctx: AudioContext) {
  const { playbackStats, playoutStats } = ctx as AudioContext & { playbackStats?: Stats; playoutStats?: Stats }
  if (playbackStats?.underrunEvents !== undefined)
    return { events: playbackStats.underrunEvents, seconds: playbackStats.underrunDuration ?? 0 }
  if (playoutStats?.fallbackFramesEvents !== undefined)
    return { events: playoutStats.fallbackFramesEvents, seconds: (playoutStats.fallbackFramesDuration ?? 0) / 1000 }
}
const gaps = (count: number, seconds: number) =>
  count ? count + (count === 1 ? ' gap, ' : ' gaps, ') + Math.round(seconds * 1000) + ' ms in total' : 'None'

export function soundDetails(): Record<string, string> {
  if (!source || source.ctx.state === 'closed') return {}
  const { ctx } = source
  const lost = dropouts(ctx)
  return {
    'Audio engine': ctx.state + ', ' + ctx.sampleRate + ' Hz',
    'Audio delay': Math.round(((ctx.baseLatency || 0) + (ctx.outputLatency || 0)) * 1000) + ' ms',
    ...(lost ? { 'Sound gaps since opening': gaps(lost.events, lost.seconds) } : {}),
  }
}

export type SoundTake = { blob: Blob; details: Record<string, string> }

/** Waits for the first sound if nothing has played yet, then records. */
export function recordSound(started: () => void, ended: () => void) {
  let recorder: MediaRecorder | undefined
  let tap: MediaStreamAudioDestinationNode | undefined
  let input: Source | undefined
  let before: ReturnType<typeof dropouts>
  let canceled = false
  const chunks: Blob[] = []
  let resolve!: (take?: SoundTake) => void, reject!: (error: unknown) => void
  const result = new Promise<SoundTake | undefined>((yes, no) => {
    resolve = yes
    reject = no
  })
  const release = () => {
    if (tap) input?.node.disconnect(tap)
    tap = undefined
  }
  function begin() {
    waiting.delete(begin)
    if (recorder || !source) return
    input = source
    const { ctx } = input
    try {
      tap = ctx.createMediaStreamDestination()
      input.node.connect(tap)
      before = dropouts(ctx)
      recorder = new MediaRecorder(tap.stream, { audioBitsPerSecond: 192000 })
      recorder.ondataavailable = (e) => {
        if (e.data.size && !canceled) chunks.push(e.data)
      }
      recorder.onstop = () => {
        const after = dropouts(ctx)
        release()
        const blob = new Blob(chunks, { type: recorder!.mimeType || chunks[0]?.type })
        resolve(
          canceled || !blob.size
            ? undefined
            : {
                blob,
                details:
                  before && after
                    ? {
                        'Sound gaps while recording': gaps(
                          after.events - before.events,
                          after.seconds - before.seconds,
                        ),
                      }
                    : {},
              },
        )
        // Leaving a project closes its audio, which ends the take early.
        ended()
      }
      recorder.start(1000)
      started()
    } catch (error) {
      release()
      reject(error)
      ended()
    }
  }
  if (source && source.ctx.state !== 'closed') begin()
  else waiting.add(begin)
  const close = () => {
    waiting.delete(begin)
    if (!recorder) resolve()
    else if (recorder.state !== 'inactive') recorder.stop()
  }
  return {
    result,
    stop: close,
    cancel() {
      canceled = true
      chunks.length = 0
      close()
    },
  }
}
