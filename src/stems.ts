import { Zip, ZipDeflate } from 'fflate'
import { isolate, stemChoices, type StemOptions } from './stemPlan'
import { loopProject } from './range'
import { engine, renderGeometry } from './audio'
import type { Project } from './model'

const blockSize = 1024 * 1024
const maxBytes = 512 * blockSize
const tooLarge = 'These stems exceed 512 MiB of audio. Try a shorter project or fewer tracks.'

function filename(index: number, count: number, name: string) {
  const number = String(index + 1).padStart(Math.max(2, String(count).length), '0')
  const clean = name
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, ' ')
    .trim()
  const label =
    Array.from(clean)
      .slice(0, 55)
      .join('')
      .replace(/[. ]+$/, '') || 'Track'
  return number + ' ' + label + '.wav'
}

// Match file lengths including digital silence, updating both the PCM data
// chunk and the sample-frame count in the floating-point fact chunk.
async function addWave(zip: Zip, name: string, wave: Blob, size: number, signal?: AbortSignal) {
  const file = new ZipDeflate(name, { level: 1 })
  zip.add(file)
  for (let start = 0; start < size; start += blockSize) {
    signal?.throwIfAborted()
    const stop = Math.min(start + blockSize, size)
    const bytes = new Uint8Array(stop - start)
    if (start < wave.size) bytes.set(new Uint8Array(await wave.slice(start, stop).arrayBuffer()))
    if (!start) {
      const h = new DataView(bytes.buffer)
      const float = h.getUint16(20, true) === 3
      const header = float ? 58 : 44
      h.setUint32(4, size - 8, true)
      h.setUint32(header - 4, size - header, true)
      if (float) h.setUint32(46, (size - header) / h.getUint16(32, true), true)
    }
    file.push(bytes, stop === size)
  }
}
export async function stems(
  p: Project,
  progress: (v: string) => void,
  options: StemOptions = {},
): Promise<Blob> {
  const { bits = 16, rate = 44100, fixed = false, signal, include, mode } = options
  const project = fixed ? loopProject(p) : p
  const choices = stemChoices(project, mode)
  const selected = include ? choices.filter((stem) => include.includes(stem.tap)) : choices
  if (!selected.length) throw new Error('Add a clip to the selected range and choose at least one channel.')
  let frames = 0
  for (const stem of selected) {
    const { length } = renderGeometry(isolate(project, stem), { rate, fixed, capture: stem })
    frames = Math.max(frames, length)
  }
  const size = (frames * bits) / 4 + (bits === 32 ? 58 : 44)
  if (size * selected.length > maxBytes) throw new Error(tooLarge)
  const parts: Blob[] = []
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    parts.push(new Blob([chunk]))
  })
  // Preflight length, then render and compress one file at a time. This
  // avoids retaining a second uncompressed copy of the entire session.
  for (const [i, stem] of selected.entries()) {
    signal?.throwIfAborted()
    const number =
      mode === 'groups' ? choices.indexOf(stem) : project.tracks.findIndex((t) => t.id === stem.tap)
    const name = filename(number, mode === 'groups' ? choices.length : project.tracks.length, stem.name)
    const status = i + 1 + ' of ' + selected.length + ' · ' + stem.name
    progress('Bouncing ' + status)
    const wave = await engine.render(isolate(project, stem), { rate, bits, fixed, capture: stem, signal })
    if (wave.size > size) throw Error('The export length changed. Please try again.')
    progress('Packing ' + status)
    await addWave(zip, name, wave, size, signal)
  }
  zip.end()
  return new Blob(parts, { type: 'application/zip' })
}
