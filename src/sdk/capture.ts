import { unroll } from '../regionLoops'
import type { Workbench } from '../suite/workbench'
import { type Doc, getTime } from '../suite/model'
import type { Project } from '../model'
import type { Channels, Attachment } from './media'

async function sound(blob: Blob, label: string): Promise<Attachment> {
  if (blob.size > 1750000) throw Error('This excerpt is too long.')
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(Error('Could not encode sound.'))
    reader.readAsDataURL(blob)
  })
  // All three renderers here use masterWav's 44-byte PCM16 header.
  const pcm = new DataView(await blob.arrayBuffer(), 44)
  let peak = 0,
    sum = 0
  for (let i = 0; i < pcm.byteLength; i += 2) {
    const sample = pcm.getInt16(i, true) / 32768
    peak = Math.max(peak, Math.abs(sample))
    sum += sample * sample
  }
  const db = (v: number) => (20 * Math.log10(v)).toFixed(1)
  const levels = peak
    ? 'peak ' + db(peak) + ' dBFS · RMS ' + db(Math.sqrt((sum * 2) / pcm.byteLength)) + ' dBFS'
    : 'digital silence'
  return { kind: 'audio', data, label: label + ' · ' + levels }
}

export async function excerpt(song: Project, beat: number, trackId?: string) {
  const { engine, auditionClip } = await import('../audio')
  const { timing } = await import('../conductor')
  const map = timing(song)
  const end = Math.min(32768, map.advance(beat, 8))
  if (end <= beat) throw Error('Move the playhead earlier.')
  // Limit warped audio preparation to the audition interval. Preserve
  // absolute time and the original envelope for mid-fade comparisons.
  const tracks = song.tracks.map((t) => ({
    ...t,
    ...(trackId ? { mute: t.id !== trackId, solo: t.id === trackId } : {}),
    clips: t.clips
      .flatMap((c) => unroll(c, song.bpm))
      .filter((c) => c.start < end && c.start + c.duration > beat)
      .map((c) => auditionClip(c, beat, end, song)),
  }))
  const wav = await engine.render(
    { ...song, tracks },
    { audition: { from: beat, to: end }, bits: 16, rate: 44100 },
  )
  return sound(
    wav,
    (trackId ? 'Selected track' : 'Mix') +
      ' from beat ' +
      beat.toFixed(2) +
      ' · ' +
      map.span(beat, end).toFixed(2) +
      ' seconds',
  )
}

export async function snapshot(w: Workbench, d: Doc, t: number, most = { w: 850, h: 470 }) {
  if (d.kind === 'board') {
    const { boardBounds, boardImage } = await import('../board/operations')
    const box = boardBounds(d)
    return boardImage(w, d, box, Math.min(1, most.w / box.w, most.h / box.h))
  }
  const scale = Math.min(1, most.w / d.width, most.h / d.height)
  if (d.kind === 'video') {
    const { still } = await import('../video/encode')
    return still(w.media, d, t, scale)
  }
  await w.media.ready(d)
  return w.paint.render(d, { width: Math.max(1, d.width * scale), height: Math.max(1, d.height * scale) })
}

export async function capture(w: Workbench, d: Doc, ids: string[], time: number, choice: Channels) {
  const result: Attachment[] = []
  const last = Math.max(0, getTime(d) - 1 / d.fps)
  const from = Math.min(time, last)
  if (choice.image) {
    const times =
      d.kind === 'video' ? [...new Set([from, Math.min(last, from + 2), Math.min(last, from + 4)])] : [0]
    for (const at of times) {
      const canvas = await snapshot(w, d, at)
      const data = canvas.toDataURL('image/jpeg', 0.86).split(',')[1]
      if (!data) throw Error('No preview available')
      result.push({
        kind: 'image',
        label: d.kind === 'video' ? 'Frame at ' + at.toFixed(3) + ' seconds' : d.kind + ' composite',
        data,
      })
    }
  }
  if (choice.audio) {
    const { masterWav } = await import('../mastering')
    if (d.kind === 'video') {
      const { mix, audioInRange } = await import('../video/mix')
      const length = Math.min(8, getTime(d) - from)
      if (!length || !audioInRange(d, from, from + length).length)
        throw Error('Move to a section with sound or uncheck audio.')
      result.push(
        await sound(
          await masterWav(await mix(w.media, d, from, length), { bits: 16 }),
          'Film mix at ' + from.toFixed(2) + ' seconds · ' + length.toFixed(2) + ' seconds',
        ),
      )
    } else {
      const card = d.items.find((i) => ids.includes(i.id) && i.type === 'audio' && !i.hidden)
      const src = card && d.sources.find((x) => x.id === card.source)
      if (!src || !card || src.bytes > 32000000) throw Error('Select an audio card under 32 MB.')
      const ctx = new OfflineAudioContext(
        2,
        Math.max(1, Math.floor(Math.min(8, card.duration, src.duration - card.offset) * 44100)),
        44100,
      )
      const node = ctx.createBufferSource()
      node.buffer = await ctx.decodeAudioData(await (await w.s.files.blob(src)).arrayBuffer())
      node.connect(ctx.destination)
      node.start(0, card.offset)
      result.push(
        await sound(
          await masterWav(await ctx.startRendering(), { bits: 16 }),
          'Selected board audio from trim start',
        ),
      )
    }
  }
  return result
}
