import type { Project } from '../model'
import { timing, meter } from '../conductor'
import { type Source, type Doc, type Mark, filesOf, nano, round, validID, clamp } from '../suite/model'
import { Resources, canvas, encode, safeFilename } from '../suite/media'
import { Painter } from '../suite/render'
import { embedFonts } from '../suite/fonts'
import { saveCollection, Files } from '../suite/storage'
import { previewBlob, sendPreview } from '../suite/covers'
import { movieFrame } from '../video/composite'
import { spectrumAt } from '../suite/analysis'
import { boardBounds, boardImage } from '../board/operations'
import { afterglow } from '../photo/demo'
import { type Brief, coverArt, prepareFonts } from './art'
import { type Ratio, visualizer, plan } from './layouts'

export type Song = { music: Project; id?: string; updated?: number }
export type Music = Song | Source | undefined
export const sample = (): Source => ({
  id: nano(),
  name: 'Neon Drift.ogg',
  mime: 'audio/ogg',
  builtin: 'signal',
  width: 0,
  height: 0,
  duration: 320 / 24,
  bytes: 235032,
  hasAudio: true,
})
export type Passage = 'Full mix' | 'Loop' | '15 sec' | '30 sec' | '60 sec'
export type Spec = {
  brief: Brief
  song: Music
  art?: Source
  size: number
  ratio: Ratio
  passage: Passage
  bar: number
  film: boolean
  board: boolean
}
export function selection(song: Music, passage: Passage, bar: number) {
  const marks: Mark[] = []
  if (!song || !('music' in song))
    return { marks, duration: song?.duration || 15, bpm: song?.builtin === 'signal' ? 144 : 120 }
  const p = song.music,
    grid = meter(p),
    clock = timing(p)
  const length = Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)))
  const full = passage === 'Full mix',
    loop = passage === 'Loop'
  const start = full ? 0 : loop ? p.loopStart : grid.start(Math.max(0, bar - 1))
  const end = full ? length : loop ? p.loopEnd : Math.min(length, clock.advance(start, parseInt(passage)))
  const duration = clock.span(start, end)
  for (const m of p.markers || []) {
    if (m.beat >= start && m.beat < end)
      marks.push({
        id: nano(),
        name: m.name,
        color: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#c7fa69',
        at: round(clock.span(start, m.beat), 6),
      })
  }
  return {
    marks: marks.slice(0, 2000),
    bpm: clamp(round(clock.tempo(start), 1), 20, 400),
    duration,
    beats: full ? undefined : ([start, end] as [number, number]),
    maxBar: 1 + grid.bar(Math.max(0, length - 1e-6)),
  }
}
export type Row = { doc: Doc; id: string }
type Status = (message: string) => void
export class Producer {
  readonly media = new Resources(new Files(nano()))
  readonly paint = new Painter(this.media)
  readonly photo = afterglow()
  private rendered?: { song: Song; key: string; mix: Source }
  private element?: HTMLAudioElement
  stop() {
    if (this.element) {
      this.element.pause()
      this.element.removeAttribute('src')
      this.element.load()
      this.element = undefined
    }
  }
  dispose() {
    this.stop()
    this.media.files.dispose()
    this.paint.clear()
  }
  cover(b: Brief, art: Source | undefined, size: number, preview = false) {
    return coverArt(b, art || (b.design !== 'Orbit' ? this.photo : undefined), size, preview)
  }
  async soundtrack(spec: Spec, signal: AbortSignal, status: Status) {
    const song = spec.song
    if (!song || !('music' in song)) return song
    const { duration, beats } = selection(song, spec.passage, spec.bar)
    const key = JSON.stringify(beats)
    if (this.rendered && this.rendered.song === song && this.rendered.key === key) return this.rendered.mix
    if (duration < 0.02) throw Error('Choose a passage that includes some of the song.')
    const music = song.music
    if (
      !music.tracks.some((t) =>
        t.clips.some((c) => !c.muted && (!beats || (c.start < beats[1] && c.start + c.duration > beats[0]))),
      )
    )
      throw Error('Choose a passage with audio or MIDI in it.')
    status('Rendering a 48 kHz stereo mix…')
    const { engine } = await import('../audio')
    const section = beats
      ? (await import('../range')).loopProject({ ...music, loopStart: beats[0], loopEnd: beats[1] })
      : music
    const wav = await engine.render(section, { bits: 24, rate: 48000, signal, fixed: !!beats })
    signal.throwIfAborted()
    const mix = await this.media.add(
      new File([wav], safeFilename(music.name) + '.wav', { type: 'audio/wav' }),
    )
    if (validID(song.id))
      mix.project = { kind: 'studio', id: song.id, mode: 'mix', version: song.updated || 0, beats, live: true }
    if (this.rendered) this.media.discard(this.rendered.mix.id)
    this.rendered = { song, key, mix }
    return mix
  }
  async listen(spec: Spec, signal: AbortSignal, status: Status) {
    this.stop()
    const el = new Audio()
    this.element = el
    const mix = await this.soundtrack(spec, signal, status)
    if (!mix) return
    const url = await this.media.files.url(mix)
    const audio = await this.media.audio(mix).catch(() => undefined)
    signal.throwIfAborted()
    el.src = url
    await el.play()
    return { el, audio }
  }
  async produce(spec: Spec, folder: number, signal: AbortSignal, status: Status) {
    const { brief: b, song, size, ratio, passage, bar, art } = spec
    const { marks, duration: guess } = selection(song, passage, bar)
    const mix = spec.film ? await this.soundtrack(spec, signal, status) : undefined
    const duration = mix?.duration || Math.max(0.1, guess)
    signal.throwIfAborted()
    status('Drawing the cover…')
    await prepareFonts(b.style)
    const photo = this.cover(b, art, size)
    await this.media.ready(photo)
    const rows: Row[] = [{ id: nano(), doc: photo }]
    const image = this.paint.render(photo)
    const previews = [await previewBlob(image)]
    signal.throwIfAborted()
    if (spec.board || spec.film) {
      const png = await encode(image)
      const still = await this.media.add(
        new File([png], safeFilename(photo.name) + '.png', { type: 'image/png' }),
      )
      still.project = { kind: 'photo', id: rows[0].id, mode: 'image', version: 1, live: true }
      if (spec.film) {
        signal.throwIfAborted()
        status('Building the video timeline…')
        const doc = visualizer(b, still, mix, duration, marks, ratio)
        rows.push({ id: nano(), doc })
        const t = Math.min(3, duration * 0.48),
          scale = 720 / Math.max(doc.width, doc.height)
        const sound = mix && this.media.sounds.get(mix.id)
        const frame = movieFrame(
          this.paint,
          doc,
          t,
          new Map(),
          canvas(doc.width * scale, doc.height * scale),
          sound ? spectrumAt(sound, t) : undefined,
          true,
        )
        previews.push(await previewBlob(frame))
      }
      if (spec.board) {
        signal.throwIfAborted()
        status('Laying out the storyboard…')
        const doc = plan(b, still, duration, marks)
        rows.push({ id: nano(), doc })
        previews.push(await previewBlob(await boardImage(this, doc, boardBounds(doc), 0.44)))
      }
    }
    signal.throwIfAborted()
    for (const row of rows) row.doc = embedFonts(row.doc, this.media.files)
    const files = new Map<string, Blob>()
    for (const { doc } of rows)
      for (const src of filesOf(doc))
        if (!src.builtin && !files.has(src.id)) files.set(src.id, await this.media.files.blob(src))
    status('Saving projects…')
    await saveCollection(rows, folder, files, signal, (n) =>
      status('Saving projects · ' + Math.round(n * 100) + '%'),
    )
    // A group of thumbnails can exceed the browser’s shared 64 KiB keepalive budget.
    await Promise.allSettled(rows.map((r, n) => sendPreview(r.id, 'auto', previews[n], 1, false)))
    return rows
  }
}
