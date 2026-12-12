import { Zip, ZipDeflate } from 'fflate'
import { engine } from './audio'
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

// engine.render writes canonical 44-byte PCM headers. Pad the shorter renders
// with digital silence so every file has the same origin and exact frame count.
async function addWave(zip: Zip, name: string, wave: Blob, size: number) {
  const file = new ZipDeflate(name, { level: 1 })
  zip.add(file)
  for (let start = 0; start < size; start += blockSize) {
    const stop = Math.min(start + blockSize, size)
    const bytes = new Uint8Array(stop - start)
    if (start < wave.size) bytes.set(new Uint8Array(await wave.slice(start, stop).arrayBuffer()))
    if (!start) {
      const header = new DataView(bytes.buffer)
      header.setUint32(4, size - 8, true)
      header.setUint32(40, size - 44, true)
    }
    file.push(bytes, stop === size)
  }
}

export async function stems(project: Project, progress: (v: string) => void): Promise<Blob> {
  const tracks = project.tracks.map((track, index) => ({ track, index })).filter(({ track }) => track.clips.length)
  if (!tracks.length) throw new Error('Add a clip before exporting stems.')
  const end = Math.max(...tracks.flatMap(({ track }) => track.clips.map((c) => c.start + c.duration)))
  if (((end * 60) / project.bpm) * 44100 * 4 * tracks.length > maxBytes) throw new Error(tooLarge)

  // Render one context at a time. Preserve track effects and clip mutes, but
  // bypass the monitor mute/solo switches and restore unity master volume.
  const files: { name: string; wave: Blob }[] = []
  let size = 0
  for (const { track, index } of tracks) {
    progress('Bouncing ' + (files.length + 1) + ' of ' + tracks.length + ' · ' + track.name)
    const isolated = { ...track, mute: false, solo: false }
    const wave = await engine.render({ ...project, master: 1, tracks: [isolated] })
    size = Math.max(size, wave.size)
    if (size * tracks.length > maxBytes) throw new Error(tooLarge)
    files.push({ name: filename(index, project.tracks.length, track.name), wave })
  }
  const parts: Blob[] = []
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    parts.push(new Blob([chunk]))
  })
  for (const [i, file] of files.entries()) {
    progress('Packing ' + (i + 1) + ' of ' + files.length + ' · ' + file.name)
    await addWave(zip, file.name, file.wave, size)
  }
  zip.end()
  return new Blob(parts, { type: 'application/zip' })
}
