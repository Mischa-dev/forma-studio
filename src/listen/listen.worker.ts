import { Recording, type Ask, type Listening } from './listen'

export type ToListener =
  { rate: number; whole: Float32Array; chords?: Float32Array; bass?: Float32Array } | Ask
export type FromListener = { heard: Listening } | { error: true }
// Reading the recording takes longest, so keep it for follow-up questions.
let recording: Recording | undefined
self.onmessage = ({ data }: MessageEvent<ToListener>) => {
  try {
    if ('whole' in data) recording = new Recording(data.rate, data.whole, data.chords, data.bass)
    else if (recording) self.postMessage({ heard: recording.listen(data) } satisfies FromListener)
  } catch {
    self.postMessage({ error: true } satisfies FromListener)
  }
}
