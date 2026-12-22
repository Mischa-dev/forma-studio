import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Scan, StickyNote, X } from 'lucide-react'
import type { Workbench } from '../suite/workbench'
import { type Item, errorText } from '../suite/model'
import { type Box, type View, bounds, fromScreen, pick, toLocal } from '../suite/geometry'
import { IconButton, showKeys } from '../suite/widgets'
import { loadBoard, paintBoard, boardBounds } from './operations'
import { type Slide, glide, slideView, slidesOf } from './slides'
import { playButton } from './media'
import { canPlay, openButton } from './live'
import { openCard } from './open'
import LivePlayer from './LivePlayer'

/** Show the board to someone, one place at a time. */
export default function Present({ w, first, close }: { w: Workbench; first?: string; close: () => void }) {
  const { d } = w
  const slides = useMemo(() => slidesOf(d), [d])
  const [at, go] = useState(() =>
      Math.max(
        0,
        slides.findIndex((s) => s.id === first),
      ),
    ),
    // A look at something that isn't a slide: the whole board, or one card.
    [aside, look] = useState<Pick<Slide, 'box' | 'framed'>>()
  const n = Math.min(at, slides.length - 1),
    slide = slides[n]
  const dialog = useRef<HTMLDialogElement>(null),
    surface = useRef<HTMLCanvasElement>(null)
  const [size, resize] = useState({ w: innerWidth, h: innerHeight })
  const [playing, play] = useState(''),
    [notes, show] = useState(false),
    [idle, rest] = useState(false),
    [big, large] = useState(false),
    [stamp, ready] = useState(0),
    [fault, warn] = useState(''),
    [settled, settle] = useState<View>()
  const target = aside || slide
  const whole = aside || slide?.id === 'all'
  const view = useRef<View>(undefined)
  const swipe = useRef<{ x: number; y: number }>(undefined)

  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.focus()
    const measure = () => resize({ w: innerWidth, h: innerHeight })
    const screen = () => large(!!document.fullscreenElement)
    window.addEventListener('resize', measure)
    document.addEventListener('fullscreenchange', screen)
    return () => {
      window.removeEventListener('resize', measure)
      document.removeEventListener('fullscreenchange', screen)
      if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => {})
      el.close()
    }
  }, [])
  useEffect(() => {
    let live = true
    loadBoard(w.media, d)
      .then(() => live && ready((k) => k + 1))
      .catch((e) => live && warn(errorText(e)))
    return () => {
      live = false
    }
  }, [d])
  useEffect(() => {
    let timer = 0
    const wake = () => {
      rest(false)
      clearTimeout(timer)
      timer = window.setTimeout(() => rest(true), 2600)
    }
    wake()
    const el = dialog.current!
    el.addEventListener('pointermove', wake)
    el.addEventListener('keydown', wake)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('pointermove', wake)
      el.removeEventListener('keydown', wake)
    }
  }, [])
  function paint(v: View, box: Box, cover: number) {
    const c = surface.current
    if (!c) return
    const dpr = Math.min(2, devicePixelRatio || 1),
      pw = Math.round(size.w * dpr),
      ph = Math.round(size.h * dpr)
    if (c.width !== pw) c.width = pw
    if (c.height !== ph) c.height = ph
    const g = c.getContext('2d')!,
      ground = w.d.background === 'transparent' ? '#151619' : w.d.background
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.fillStyle = ground
    g.fillRect(0, 0, size.w, size.h)
    g.save()
    g.translate(v.x, v.y)
    g.scale(v.zoom, v.zoom)
    paintBoard(
      g,
      w.d,
      w.paint,
      { ...fromScreen(v, 0, 0), w: size.w / v.zoom, h: size.h / v.zoom },
      v.zoom,
      'show',
    )
    g.restore()
    if (cover > 0) {
      // A frame shows only itself, so its neighbours don't distract.
      g.beginPath()
      g.rect(0, 0, size.w, size.h)
      g.rect(v.x + box.x * v.zoom, v.y + box.y * v.zoom, box.w * v.zoom, box.h * v.zoom)
      g.globalAlpha = cover
      g.fill('evenodd')
      g.globalAlpha = 1
    }
  }
  const shown = useRef<typeof target>(undefined)
  const covered = useRef(0)
  useEffect(() => {
    if (!target) return
    const end = slideView(target, size.w, size.h),
      start = view.current,
      from = covered.current,
      to = target.framed ? 1 : 0
    const arrive = () => {
      view.current = end
      covered.current = to
      shown.current = target
      paint(end, target.box, to)
      settle(end)
    }
    const still = shown.current && JSON.stringify(shown.current.box) === JSON.stringify(target.box)
    // What was playing belongs to the place we are leaving.
    if (start && !still) play('')
    if (!start || still || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      arrive()
      return
    }
    settle(undefined)
    const left = shown.current!.box,
      begin = performance.now(),
      time = 950
    let id = 0
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - begin) / time))
      if (t >= 1) return arrive()
      const v = (view.current = glide(start, end, t, size.w, size.h))
      const away = t < 0.5
      covered.current = away ? from * Math.max(0, 1 - t * 4) : to * Math.max(0, t * 4 - 3)
      paint(v, away ? left : target.box, covered.current)
      id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(id)
      shown.current = target
    }
  }, [target, size, stamp])

  function step(by: number) {
    if (aside) return look(undefined)
    go(Math.min(slides.length - 1, Math.max(0, n + by)))
  }
  const overview = () => look(aside ? undefined : { box: boardBounds(d), framed: false })
  function press(x: number, y: number) {
    const v = view.current
    if (!v || !settled) return step(1)
    const p = fromScreen(v, x, y)
    const card = pick(
      d.items.filter((i) => !i.from && i.type !== 'frame'),
      p,
      v.zoom,
    )
    if (card) {
      const local = toLocal(card, p)
      if (openButton(card, local)) return openCard(card)
      if (canPlay(card) && (playButton(card, local) || whole)) return play(card.id)
      if (whole) {
        const box = bounds(card)
        const here = aside && JSON.stringify(aside.box) === JSON.stringify(box)
        return look(here ? undefined : { box, framed: false })
      }
    }
    if (aside) return look(undefined)
    step(x < size.w * 0.25 ? -1 : 1)
  }
  const player = d.items.find((i) => i.id === playing)
  return (
    <dialog
      ref={dialog}
      className="bd-present"
      tabIndex={-1}
      aria-label="Board presentation"
      data-idle={idle}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return
        const button = e.target instanceof HTMLButtonElement && (e.key === ' ' || e.key === 'Enter')
        const run = {
          ArrowRight: () => step(1),
          ArrowDown: () => step(1),
          PageDown: () => step(1),
          ' ': () => step(1),
          Enter: () => step(1),
          ArrowLeft: () => step(-1),
          ArrowUp: () => step(-1),
          PageUp: () => step(-1),
          Backspace: () => step(-1),
          Home: () => (look(undefined), go(0)),
          End: () => (look(undefined), go(slides.length - 1)),
          o: overview,
          n: () => show(!notes),
        }[e.key.length === 1 ? e.key.toLowerCase() : e.key]
        if (!run || button) return
        e.preventDefault()
        run()
      }}
    >
      <canvas
        ref={surface}
        role="img"
        aria-label={aside ? 'Whole board' : slide?.name}
        onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
        onPointerUp={(e) => {
          const a = swipe.current
          swipe.current = undefined
          if (!a || e.button) return
          const dx = e.clientX - a.x
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - a.y)) step(dx < 0 ? 1 : -1)
          else if (Math.hypot(dx, e.clientY - a.y) < 12) press(e.clientX, e.clientY)
        }}
        onContextMenu={(e) => e.preventDefault()}
      />
      {player && settled && (
        <LivePlayer key={player.id} w={w} i={player} view={settled} stop={() => play('')} />
      )}
      {notes && slide && !aside && (
        <aside className="bd-present-notes">
          <b>{slide.name}</b>
          <p>{slide.notes || 'No notes for this part. Add them under a frame’s Direction.'}</p>
        </aside>
      )}
      <div className="bd-present-bar">
        <IconButton
          icon={ChevronLeft}
          label="Previous"
          disabled={!n && !aside}
          run={() => step(-1)}
          size={18}
        />
        <small aria-live="polite">
          {n + 1} / {slides.length}
        </small>
        <strong>{fault || (aside ? d.name : slide?.name)}</strong>
        <IconButton
          icon={ChevronRight}
          label="Next"
          disabled={n >= slides.length - 1 && !aside}
          run={() => step(1)}
          size={18}
        />
        <IconButton icon={Scan} label={'Whole board  ' + showKeys('O')} active={!!aside} run={overview} />
        <IconButton
          icon={StickyNote}
          label={'Notes  ' + showKeys('N')}
          active={notes}
          run={() => show(!notes)}
        />
        {document.fullscreenEnabled && (
          <IconButton
            icon={big ? Minimize2 : Maximize2}
            label={big ? 'Exit full screen' : 'Full screen'}
            run={() =>
              void (big ? document.exitFullscreen() : dialog.current!.requestFullscreen()).catch(() => {})
            }
          />
        )}
        <IconButton icon={X} label="Stop presenting" run={close} />
      </div>
    </dialog>
  )
}
