import { followVoice, type Voiced } from './follow'
import { readNotes, type Hummed } from './notes'

export type ToHum = { sound: Float32Array; rate: number }
export type FromHum = { voice: Voiced; notes: Hummed[] } | { error: true }
self.onmessage = ({ data }: MessageEvent<ToHum>) => {
  try {
    const voice = followVoice(data.sound, data.rate)
    self.postMessage({ voice, notes: readNotes(voice) } satisfies FromHum)
  } catch {
    self.postMessage({ error: true } satisfies FromHum)
  }
}
