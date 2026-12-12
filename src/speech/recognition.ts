import { type RequestSettings, type Status, type Transcript, type Segment, acquire } from './models'
import { fromPauses, activity } from '../video/alignment'
import { round, clamp } from '../suite/model'
import { words } from '../suite/karaoke'
export async function transcribe(
  pcm: Float32Array,
  settings: RequestSettings,
  localOnly: boolean,
  signal: AbortSignal,
  progress: Status,
) {
  const files = await acquire(settings.size, signal, (m, n) => progress(m, 0.15 * n), localOnly)
  signal.throwIfAborted()
  progress('Starting speech engine on this device…', 0.16)
  return new Promise<Transcript>((resolve, reject) => {
    const worker = new Worker(new URL('./recognition.worker.ts', import.meta.url), { type: 'module' })
    const abort = () => {
      finish()
      reject(signal.reason)
    }
    function finish() {
      worker.terminate()
      signal.removeEventListener('abort', abort)
    }
    worker.onmessage = ({ data }) => {
      if (data.result) {
        finish()
        resolve(data.result)
      } else if (data.error) {
        finish()
        reject(Error(data.error))
      } else progress(data.status, 0.16 + data.n * 0.84)
    }
    worker.onerror = () => {
      finish()
      reject(Error('Could not start the speech engine. Use a current browser with WebAssembly SIMD.'))
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.postMessage({ pcm, settings, files }, Object.values(files))
  })
}

function shortLines(str: string, width: number) {
  const parts = words(str)
  const rows: string[] = []
  let pos = 0
  for (let k = 0; k < parts.length; k++) {
    const end = parts[k].to
    if (k > pos && end - parts[pos].from > width) {
      rows.push(str.slice(parts[pos].from, parts[k - 1].to))
      pos = k
    }
    const sentence = /[.!?…;。！？]$/u.test(parts[k].text)
    const clause = /[,，]$/u.test(parts[k].text)
    if (k === parts.length - 1 || sentence || (clause && end - parts[pos].from >= width * 0.47)) {
      rows.push(str.slice(parts[pos].from, end))
      pos = k + 1
    }
  }
  return rows
}
export function refine(segments: Segment[], pcm: Float32Array, width = 44) {
  const result: (Segment & { times: number[] })[] = []
  for (const row of segments) {
    const lines = shortLines(row.text, width)
    const tokens = lines.map((line) => words(line).map((w) => Math.sqrt(w.text.length)))
    const part = pcm.subarray(Math.round(row.start * 16000), Math.round(row.end * 16000))
    const spans = activity(part, 16000)
    const sub = fromPauses(spans.length ? spans : [{ a: 0, b: row.end - row.start }], tokens)
    for (const [k, line] of sub.entries()) {
      const start = round(line.a + row.start, 3),
        end = round(line.b + row.start, 3)
      if (end - start < 0.005) continue
      const times = line.words.map((t) => round(clamp((row.start + t - start) / (end - start), 0, 1), 6))
      result.push({ text: lines[k], start, end, times })
    }
  }
  return result
}
