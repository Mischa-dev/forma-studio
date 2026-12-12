import { useEffect, useRef, useState } from 'react'
import { Square, Play, Maximize } from 'lucide-react'
import { type Source, nano, errorText, timecode } from '../suite/model'
import { draw, loadImage } from '../suite/media'
import { movieFrame } from '../video/composite'
import { spectrumAt } from '../suite/analysis'
import { boardBounds, boardImage } from '../board/operations'
import { Tabs } from '../suite/widgets'
import { type Producer, type Spec, selection } from './produce'
import { type Design, designs, prepareFonts } from './art'
import { plan, visualizer } from './layouts'
export type PreviewMode = 'Cover' | 'Video' | 'Board'
export type Play = { el: HTMLAudioElement; audio?: AudioBuffer }
type Props = {
  mode: PreviewMode
  setMode: (mode: PreviewMode) => void
  spec: Spec
  studio: Producer
  choose: (design: Design) => void
  play?: Play
  listen: () => void
  busy: boolean
}

function duration(t: number) {
  return timecode(t, 30, false)
}
function output(target: HTMLCanvasElement, src: HTMLCanvasElement) {
  target.width = src.width
  target.height = src.height
  draw(target).drawImage(src, 0, 0)
}
export default function Preview({ spec, studio, mode, setMode, play, listen, choose, busy }: Props) {
  const ref = useRef<HTMLCanvasElement>(null),
    clock = useRef<HTMLSpanElement>(null),
    tray = useRef<HTMLDivElement>(null)
  const [error, warn] = useState(''),
    [zoom, expand] = useState(false)
  const { brief: b, art, bar, song, passage, ratio } = spec
  const { duration: length, marks } = selection(song, passage, bar)
  const seconds = Math.max(0.1, length)
  useEffect(() => {
    let canceled = false
    const render = async () => {
      await prepareFonts(b.style)
      await studio.media.image(art || studio.photo)
      if (canceled) return
      for (const design of designs) {
        const target = tray.current?.querySelector<HTMLCanvasElement>('[data-design="' + design + '"]')
        if (!target) continue
        const doc = studio.cover({ ...b, design }, art, 1000, true)
        studio.paint.render(doc, { target, width: 190, height: 190, preview: true })
      }
    }
    const id = setTimeout(() => void render().catch((e) => !canceled && warn(errorText(e))), 120)
    return () => {
      canceled = true
      clearTimeout(id)
    }
  }, [b, art, studio])
  useEffect(() => {
    let canceled = false,
      anim = 0
    const src: Source = {
      id: nano(),
      mime: 'image/png',
      width: 840,
      height: 840,
      name: 'Sleeve',
      duration: 0,
      bytes: 0,
    }
    const render = async () => {
      const target = ref.current
      if (!target) return
      await prepareFonts(b.style)
      await studio.media.image(art || studio.photo)
      if (canceled) return
      const doc = studio.cover(b, art, 1000)
      const resolution = zoom ? 1400 : mode === 'Cover' ? 840 : 570
      const image = studio.paint.render(doc, { width: resolution, height: resolution, preview: true })
      warn('')
      if (mode === 'Cover') return output(target, image)
      if (mode === 'Board') {
        const board = plan(b, src, seconds, marks)
        const pic = await loadImage(image.toDataURL('image/png'))
        if (canceled) return
        studio.media.images.set(src.id, pic)
        const view = await boardImage(studio, board, boardBounds(board), zoom ? 1 : 0.67)
        studio.media.images.delete(src.id)
        if (!canceled) output(target, view)
        return
      }
      const video = visualizer(b, src, undefined, seconds, marks, ratio)
      const media = new Map(video.items.filter((i) => i.source).map((i) => [i.id, image]))
      const scale = (zoom ? 1400 : ratio === '16:9' ? 820 : 610) / Math.max(video.width, video.height)
      target.width = Math.round(video.width * scale)
      target.height = Math.round(video.height * scale)
      let last = 0
      const frame = (now: number) => {
        if (canceled) return
        if (play) anim = requestAnimationFrame(frame)
        if (play && now - last < 1000 / 24) return
        last = now
        const t = Math.min(seconds - 0.001, play ? play.el.currentTime : Math.min(3, seconds * 0.54))
        if (clock.current) clock.current.textContent = duration(t) + ' / ' + duration(seconds)
        movieFrame(
          studio.paint,
          video,
          t,
          media,
          target,
          play?.audio ? spectrumAt(play.audio, t) : undefined,
          true,
        )
      }
      frame(performance.now())
    }
    const id = setTimeout(() => void render().catch((e) => !canceled && warn(errorText(e))), play ? 0 : 35)
    return () => {
      canceled = true
      clearTimeout(id)
      cancelAnimationFrame(anim)
      studio.media.images.delete(src.id)
    }
  }, [b, art, mode, ratio, bar, song, passage, studio, play, zoom])
  const dimensions =
    mode === 'Cover'
      ? spec.size + ' × ' + spec.size
      : mode === 'Video'
        ? ratio === '16:9'
          ? '1920 × 1080'
          : ratio === '9:16'
            ? '1080 × 1920'
            : '1080 × 1080'
        : '4 shots'
  const options = [
    'Cover',
    ...(spec.film ? ['Video'] : []),
    ...(spec.board ? ['Board'] : []),
  ] as PreviewMode[]
  return (
    <div className={'rel-views' + (zoom ? ' is-large' : '')}>
      <div className="rel-toolbar">
        <Tabs value={mode} set={setMode} options={options} label="Preview" />
        <button
          type="button"
          className="s-btn"
          aria-label={zoom ? 'Close large preview' : 'Enlarge preview'}
          title={zoom ? 'Close large preview' : 'Enlarge preview'}
          aria-pressed={zoom}
          onClick={() => expand(!zoom)}
        >
          <Maximize size={15} />
        </button>
      </div>
      <div className="rel-print">
        <canvas aria-label={mode + ' preview'} ref={ref} />
        {error && <span role="alert">{error}</span>}
      </div>
      <div className="rel-caption">
        <span>{dimensions}</span>
        {mode === 'Video' && <span ref={clock}>{duration(seconds)}</span>}
        {song && spec.film ? (
          <button type="button" className="s-chip" aria-pressed={!!play} onClick={listen} disabled={busy}>
            {play ? <Square size={12} /> : <Play size={12} />}
            {play ? 'Stop preview' : 'Play preview'}
          </button>
        ) : (
          <span>{mode === 'Board' ? 'Direction' : 'Artwork'}</span>
        )}
      </div>
      <div className="rel-layouts" ref={tray} aria-label="Artwork layout">
        {designs.map((design) => (
          <button
            type="button"
            key={design}
            onClick={() => choose(design)}
            aria-pressed={b.design === design}
            aria-label={design}
          >
            <canvas width={190} height={190} data-design={design} />
            {design}
          </button>
        ))}
      </div>
    </div>
  )
}
