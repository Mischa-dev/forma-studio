import { type Doc, type Item, clamp, round } from '../suite/model'
import type { Workbench } from '../suite/workbench'
import { bounds, overlap, type Box } from '../suite/geometry'
import { type ShotLayer, type ShotPlan, sequence, story } from '../suite/shotPlan'
import { type Handoff, sendTo, toShelf } from '../suite/storage'
import { encode, openVideo, releaseMedia, safeFilename } from '../suite/media'
import { storyStill, storyStills, storyView } from './operations'
import { cue, videoPicture } from './media'
import { validateBed } from './soundtrack'

export const shapes = { Landscape: [1920, 1080], Vertical: [1080, 1920], Square: [1080, 1080] } as const
export type Shape = keyof typeof shapes
/** The movie shape closest to the first shot. */
export function shapeOf(frames: Item[]): Shape {
  const b = frames[0] && bounds(frames[0])
  const r = b ? b.w / b.h : 1.78
  return r > 1.2 ? 'Landscape' : r < 0.84 ? 'Vertical' : 'Square'
}
const shared = (a: Box, b: Box) => ({
  x: Math.max(a.x, b.x),
  y: Math.max(a.y, b.y),
  w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)),
  h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)),
})
export type Footage = {
  clip: Item
  /** Where the clip sits in the movie. */
  place: Pick<Item, 'x' | 'y' | 'w' | 'h' | 'rotation' | 'fit' | 'radius'>
  above: string[]
  covers: boolean
}
/**
 * The video a shot is about, if it has one. A small reference clip beside
 * the drawing stays part of the picture.
 */
export function footageIn(d: Doc, frame: Item, width: number, height: number): Footage | undefined {
  const f = bounds(frame),
    items = d.items.filter((i) => !i.hidden && !i.from && i.type !== 'frame' && i.type !== 'audio')
  let clip: Item | undefined,
    best = 0.45
  for (const i of items) {
    if (i.type !== 'video' || i.opacity < 0.05) continue
    const s = shared(f, bounds(i)),
      part = (s.w * s.h) / (f.w * f.h)
    if (part >= best) {
      best = part
      clip = i
    }
  }
  if (!clip) return
  const k = Math.min(width / f.w, height / f.h),
    box = bounds(clip),
    // A shot of another shape leaves bars. Footage must not run into them.
    trim = Math.abs(f.w / f.h - width / height) > 0.01 && !clip.rotation,
    b = trim
      ? shared(f, box)
      : {
          x: clip.x - (clip.w * clip.scale) / 2,
          y: clip.y - (clip.h * clip.scale) / 2,
          w: clip.w * clip.scale,
          h: clip.h * clip.scale,
        }
  // A frame drawn around nothing but a clip means that clip, not the space beside it.
  const alone =
    !clip.rotation &&
    !items.some((i) => i !== clip && i.shotLabel?.frame !== frame.id && overlap(bounds(i), f))
  const covers = alone || (best > 0.985 && !clip.rotation)
  return {
    clip,
    covers,
    above: items
      .slice(items.indexOf(clip) + 1)
      .filter((i) => overlap(bounds(i), f))
      .map((i) => i.id),
    place: alone
      ? { x: width / 2, y: height / 2, w: width, h: height, rotation: 0, fit: 'cover', radius: 0 }
      : {
          x: round(width / 2 + (b.x + b.w / 2 - f.x - f.w / 2) * k),
          y: round(height / 2 + (b.y + b.h / 2 - f.y - f.h / 2) * k),
          w: round(b.w * k),
          h: round(b.h * k),
          rotation: clip.rotation,
          fit: 'cover',
          radius: covers ? 0 : round((clip.radius || 0) * clip.scale * k),
        },
  }
}
export type CutOptions = {
  shape?: Shape
  fps?: number
  /** One length for every shot, in place of their own. */
  uniform?: number
  /** Use the clips in the shots, not pictures of them. */
  footage?: boolean
  soundtrack?: boolean
  animate?: boolean
  subtitles?: boolean
  labels?: boolean
  lossless?: boolean
}
/** Turn the storyboard into a new Video project: one step, nothing to fill in. */
export async function roughCut(w: Workbench, options: CutOptions = {}) {
  const { footage = true, animate = true, subtitles = true, labels = false, lossless = false } = options
  const d = w.d,
    frames = story(d),
    fps = options.fps || d.fps,
    cuts = sequence(frames, fps, options.uniform),
    total = cuts.at(-1)?.end || 0
  if (!frames.length) throw Error('Draw a frame around the cards for your first shot.')
  if (frames.length > 500 || total > 86400)
    throw Error('Video supports up to 500 shots and 24 hours per sequence.')
  const [width, height] = shapes[options.shape || shapeOf(frames)]
  const score = options.soundtrack === false ? undefined : cue(d)
  if (score) validateBed(score.sound, total, frames.length)
  const view = storyView(d, labels)
  const clips = frames.map((f) => (footage ? footageIn(view, f, width, height) : undefined))
  let files: string[], plan: ShotPlan['frames']
  if (!clips.some(Boolean)) {
    files = await storyStills(w, frames, width, height, labels, lossless)
    plan = cuts.map(({ frame: { name, shot }, duration }) => ({ name, shot, duration }))
  } else {
    files = []
    plan = []
    const placed = new Map<string, number>()
    const put = async (file: Blob, name: string, key = '', credit?: Parameters<typeof toShelf>[5]) => {
      const old = placed.get(key)
      if (key && old !== undefined) return old
      files.push((await toShelf(file, name, 'board', undefined, undefined, credit)).id)
      if (key) placed.set(key, files.length - 1)
      return files.length - 1
    }
    for (const [n, { frame, duration }] of cuts.entries()) {
      w.s.setBusy('Building shot ' + (n + 1) + ' of ' + frames.length + '…')
      const base = safeFilename(d.name + ' ' + (n + 1) + ' ' + frame.name).slice(0, 100)
      const still = async (doc: Doc, clear = false) => {
        const { file } = await storyStill(w, doc, frame, width, height, lossless || clear, clear)
        return put(file, base + (clear ? ' over' : '') + (lossless || clear ? '.png' : '.jpg'))
      }
      const { name, shot } = frame
      const found = clips[n],
        src = found && d.sources.find((s) => s.id === found.clip.source)
      const room = src ? Math.min(src.duration - found!.clip.offset, found!.clip.duration) : 0
      const length = Math.floor(Math.min(room, duration) * fps + 0.001) / fps
      if (!found || !src || length < Math.min(0.2, duration)) {
        plan.push({ name, shot, duration, layers: [{ file: await still(view), from: 0, duration }] })
        continue
      }
      const { clip, place, above, covers } = found,
        layers: ShotLayer[] = []
      // Template captions describe the shot. They don't belong on real footage.
      const labelled = (i: Item) => !labels && i.shotLabel?.frame === frame.id
      const over = new Set(above)
      const rest = view.items.filter((i) => !labelled(i))
      layers.push({
        file: await put(await w.media.files.blob(src), src.name, src.id, src.credit),
        from: 0,
        duration: length,
        project: src.project,
        props: {
          ...place,
          offset: clip.offset,
          opacity: clip.opacity,
          volume: clamp(clip.volume, 0, 4),
          muted: score || clip.muted ? true : undefined,
          grade: clip.grade,
          flipX: clip.flipX,
          flipY: clip.flipY,
        },
      })
      if (duration - length > 0.5 / fps) {
        // The shot is longer than its clip. Hold the last picture until the cut.
        const video = openVideo(await w.media.files.url(src))
        try {
          const last = await videoPicture(video, clip.offset + length - 0.5 / fps, 1920)
          layers.push({
            file: await put(await encode(last, 'image/jpeg', 0.95), base + ' hold.jpg'),
            from: length,
            duration: duration - length,
            props: {
              ...place,
              opacity: clip.opacity,
              grade: clip.grade,
              flipX: clip.flipX,
              flipY: clip.flipY,
            },
          })
        } finally {
          releaseMedia(video)
        }
      }
      if (rest.some((i) => over.has(i.id)))
        layers.push({
          file: await still(
            {
              ...view,
              background: 'transparent',
              items: rest.filter((i) => over.has(i.id) || i.type === 'frame'),
            },
            true,
          ),
          lane: 'over',
          from: 0,
          duration,
        })
      if (!covers || clip.opacity < 1)
        layers.push({
          file: await still({ ...view, items: rest.filter((i) => i !== clip && !over.has(i.id)) }),
          lane: 'under',
          from: 0,
          duration,
        })
      plan.push({ name, shot, duration, layers })
    }
  }
  if (score)
    files.push(
      (
        await toShelf(
          await w.media.files.blob(score.src),
          score.src.name,
          'board',
          d.bpm,
          undefined,
          score.src.credit,
        )
      ).id,
    )
  if (w.s.dirty) await w.s.flush()
  const handoff: Handoff = {
    files,
    name: d.name + ' · ' + (footage && clips.some(Boolean) ? 'Rough cut' : 'Animatic'),
    seconds: options.uniform || 3,
    bpm: d.bpm,
    fps,
    story: { size: [width, height], soundtrack: score?.sound, frames: plan, animate, subtitles },
  }
  await sendTo('video', handoff)
}
export const makeRoughCut = (w: Workbench, options?: CutOptions) =>
  w.s.task('Building your rough cut…', () => roughCut(w, options))
