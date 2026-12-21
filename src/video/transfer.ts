import { sequence, camera, shotName } from '../suite/shotPlan'
import { caption } from './timeline'
import { type Handoff } from '../suite/storage'
import { type Doc, type Item, item, lane, nano, clamp } from '../suite/model'

/** Keep stems, artwork, graphics and musical cues editable after a handoff. */
export function arrangeMusic(d: Doc, h: Omit<Handoff, 'files'>): Doc {
  if (h.story) return arrangeStory(d, h.story, h.fps)
  const mix = d.items.find((i) => i.type === 'audio')
  const duration = mix?.duration || h.seconds
  if (!mix || !h.design || !duration) return d
  const marks = (h.cues || [])
    .filter((c) => c.at <= duration + 0.001 && c.at >= 0)
    .slice(0, 2000)
    .map((m) => ({ ...m, id: nano() }))
  const picture = d.items.find((i) => i.type === 'image' || i.type === 'video')
  const next = { ...d, fps: Math.round(clamp(h.fps || d.fps, 1, 120)), markers: marks }
  const song = { ...mix, name: d.name }
  const sound = lane('audio', 'Mix')
  if (h.design === 'score' && picture?.type === 'video') {
    const start = h.videoOffset || 0
    return {
      ...next,
      items: [
        {
          ...picture,
          muted: true,
          start: Math.max(0, start),
          offset: Math.max(0, -start),
          duration: Math.max(0.001, picture.duration + Math.min(0, start)),
        },
        song,
      ],
    }
  }
  if (h.design === 'plain') return { ...next, items: [song] }
  if (h.design === 'cover' && picture) {
    return { ...next, items: [{ ...picture, duration }, song] }
  }
  // This is an ordinary editable arrangement. All geometry lives in the sequence.
  const [titles, meters, art, light, bg] = [
    lane('title', 'Type', '#f0d58c'),
    lane('title', 'Spectrum', '#80e3ff'),
    lane('picture', 'Cover', '#fba983'),
    lane('title', 'Motion', '#b3a0ff'),
    lane('picture', 'Backdrop', '#798aff'),
  ]
  const time = { duration },
    x = 960,
    y = 540
  const items: Item[] = [
    { ...song, lane: sound.id },
    item('shape', 'Plum dusk', {
      lane: bg.id,
      ...time,
      x,
      y,
      w: 1920,
      h: 1080,
      shape: 'gradient',
      gradientAngle: 145,
      colors: ['#29223c', '#14101d', '#242036'],
    }),
    item('motion', 'Orbit', {
      lane: light.id,
      ...time,
      x: 454,
      y,
      w: 1450,
      h: 1450,
      motion: 'orbit',
      rate: 0.24,
      density: 50,
      outline: 1.8,
      intensity: 0.75,
      opacity: picture ? 0.24 : 0.57,
      color: '#c8acff',
    }),
  ]
  if (picture) {
    items.push({
      ...picture,
      lane: art.id,
      ...time,
      x: 512,
      y,
      w: 719,
      h: 719,
      fit: 'cover',
      shadow: 65,
      shadowY: 29,
      shadowColor: '#010109',
      keys: [
        { id: nano(), at: 0, ease: 'out', values: { scale: 0.91 } },
        { id: nano(), at: Math.min(duration / 2, 0.86), ease: 'smooth', values: { scale: 1 } },
      ],
    })
  } else {
    items.push(
      item('motion', 'Pulse', {
        lane: art.id,
        ...time,
        x: 464,
        y,
        w: 820,
        h: 820,
        motion: 'pulse',
        intensity: 1.18,
        color: '#c3f668',
        density: 96,
        outline: 5,
      }),
    )
  }
  const name = d.name.trim().toUpperCase().slice(0, 64)
  const lead = name.length <= 13 ? 144 : name.length <= 26 ? 112 : 80
  items.push(
    item('motion', 'Spectrum', {
      ...time,
      lane: meters.id,
      x: 1378,
      y: 760,
      w: 769,
      h: 154,
      motion: 'spectrum',
      intensity: 1.68,
      density: 86,
      color: '#d2f79a',
    }),
    item('text', d.name.slice(0, 150), {
      ...time,
      lane: titles.id,
      x: 1385,
      y: 470,
      w: 792,
      h: 400,
      text: name,
      font: 'Anton',
      size: lead,
      align: 'left',
      leading: 1.1,
      tracking: -1,
      color: '#fbf5ff',
      keys: [
        { id: nano(), at: 0, ease: 'out', values: { y: 506 } },
        { id: nano(), at: Math.min(duration / 2, 0.8), ease: 'smooth', values: { y: 470 } },
      ],
    }),
    item('text', 'Tempo', {
      ...time,
      lane: titles.id,
      x: 1380,
      y: 224,
      w: 770,
      h: 84,
      text: 'STEREO     /     ' + d.bpm + ' BPM',
      font: 'IBM Plex Mono',
      size: 26,
      tracking: 4,
      align: 'left',
      color: '#ccbde7',
    }),
  )
  return { ...next, width: 1920, height: 1080, lanes: [titles, meters, art, light, bg, sound], items }
}

export function arrangeStory(d: Doc, plan: import('../suite/shotPlan').ShotPlan, fps = d.fps): Doc {
  const shots = sequence(plan.frames, fps)
  const score = plan.soundtrack
  const guide = score ? d.items.find((q) => q.type === 'audio') : undefined
  const pictures = d.items.filter((i) => i !== guide)
  if (!shots.length || shots.length !== pictures.length || shots.some((x) => x.end > 86400))
    throw Error('The number or length of storyboard frames does not match this movie.')
  const subtitles = lane('title', 'Dialogue', '#efad6f')
  const captions: Item[] = []
  const items = shots.map(({ frame, start, duration, index }) => {
    const clip = pictures[index]
    const name = shotName(frame, index),
      shot = frame.shot || {}
    if (shot.dialogue?.trim() && plan.subtitles)
      captions.push(caption(d, subtitles.id, shot.dialogue, start, duration))
    const first = camera(shot.movement, d, clip, 0),
      last = camera(shot.movement, d, clip, 1)
    const keys =
      plan.animate && (first.scale !== 1 || last.scale !== 1)
        ? [first, last].map((values, n) => ({
            id: nano(),
            ease: 'smooth' as const,
            at: n ? Math.max(1 / fps, duration - 1 / fps) : 0,
            values,
          }))
        : undefined
    return { ...clip, name, start, duration, shot, keys }
  })
  const markers = items.map((i) => ({ id: nano(), name: i.name, at: i.start, color: '#7ed3f5' }))
  const lanes = d.lanes.map((t) =>
    t.id === items[0].lane
      ? { ...t, name: 'Storyboard' }
      : guide && t.id === guide.lane
        ? { ...t, name: 'Soundtrack' }
        : t,
  )
  if (captions.length) lanes.unshift(subtitles)
  const music: Item[] = []
  let sources = d.sources
  if (guide && score) {
    const total = shots.at(-1)!.end,
      src = d.sources.find((s) => s.id === guide.source)
    if (!src) throw Error('The soundtrack file is missing. Send the mix from Music again.')
    if (score.project) sources = sources.map((s) => (s === src ? { ...s, project: score.project } : s))
    const span = Math.min(score.duration, src.duration - score.offset)
    if (span < 0.001 || (score.repeat && Math.ceil(total / span) + items.length + captions.length > 3000))
      throw Error('Choose a longer soundtrack or turn off repeat.')
    for (let start = 0; start < total - 0.0009; start += span) {
      const duration = Math.min(span, total - start)
      const end = !score.repeat || start + duration >= total - 0.001
      // A long fade may cross one or more repeat boundaries. Keep the simple
      // cases as ordinary clip fades and key the volume across earlier repeats.
      const tail = score.repeat ? total : Math.min(span, total)
      const first = Math.max(0, tail - start - score.fade)
      const level = (at: number) =>
        score.volume * (score.fade ? clamp((tail - start - at) / score.fade, 0, 1) : 1)
      const keys =
        !end && first < duration
          ? [0, ...(first > 0 ? [first] : []), duration].map((at) => ({
              id: nano(),
              at,
              ease: 'linear' as const,
              values: { volume: level(at) },
            }))
          : undefined
      music.push({
        ...guide,
        id: start ? nano() : guide.id,
        name: score.name,
        start,
        duration,
        volume: level(0),
        offset: score.offset,
        keys,
        audioOut: end ? Math.min(duration, score.fade) : 0,
      })
      if (!score.repeat) break
    }
  }
  return { ...d, fps, markers, items: [...items, ...captions, ...music], lanes, sources }
}
