import { useState } from 'react'
import { ArrowUpRight, CassetteTape, Clapperboard, ImagePlus, Film } from 'lucide-react'
import { type Shot, type Item, item, type Doc, nano } from '../suite/model'
import { bounds, enclose } from '../suite/geometry'
import { shotNo, story } from '../suite/shotPlan'
import { type WorkProps } from '../suite/workbench'
import { Modal, Help, Tabs } from '../suite/widgets'

type Step = [string, number, Shot['framing'], Shot['movement'], string]
const ideas: Record<string, Step[]> = {
  'Song teaser': [
    ['First light', 2, 'Extreme wide', 'Push in', 'Open on the location. Let the first chord breathe.'],
    ['Texture', 1.5, 'Detail', 'Static', 'Cut to a reflection or a small detail on a drum hit.'],
    ['Build', 2, 'Medium', 'Pan right', 'Follow a gesture as the rhythm builds.'],
    ['Hook', 4, 'Close-up', 'Pull out', 'Hold on the performance through the hook.'],
    ['Afterimage', 2.5, 'Wide', 'Tilt up', 'Bring the opening colors back into the frame.'],
    ['Title', 3, 'Full', 'Static', 'Reveal the title and hold through the last note.'],
  ],
  'Short film': [
    ['Establish', 4, 'Wide', 'Pan left', 'Where are we, and what has just changed?'],
    ['Character', 3, 'Medium', 'Push in', 'Introduce the person who notices first.'],
    ['Discovery', 2, 'Detail', 'Static', 'Show the clue. Cut before the explanation.'],
    ['Reaction', 3, 'Close-up', 'Static', 'Let the reaction carry the scene.'],
    ['Choice', 3, 'Over shoulder', 'Track', 'Follow the decision.'],
    ['Exit', 5, 'Extreme wide', 'Pull out', 'Leave on an image that changes the first shot.'],
  ],
  'Cover reveal': [
    ['Texture', 2, 'Extreme close-up', 'Pull out', 'Open tight on a single color or texture.'],
    ['Movement', 2, 'Detail', 'Pan right', 'Follow the shape across the cover.'],
    ['Reveal', 3, 'Wide', 'Push in', 'Bring the full artwork into view.'],
    ['Title', 3, 'Full', 'Static', 'Finish on the song title.'],
  ],
}
export function build(d: Doc, which: string, ratio: string, refs: Item[], title: string) {
  const visible = d.items.filter((i) => !i.from && !i.hidden)
  const all = visible.length ? enclose(visible.map(bounds)) : { x: 0, y: -115, w: 0, h: 0 }
  const first = 1 + Math.max(0, ...story(d).map((i) => i.order || 0))
  const steps: Step[] =
    ideas[which] || refs.map((i, k) => [i.name, 3, 'Full', k % 2 ? 'Pull out' : 'Push in', ''])
  const color = ['#feaa84', '#c7c4ff', '#bdea76', '#80ddda', '#fdd16b', '#ffa1ba']
  const w = ratio === '9:16' ? 450 : 800,
    h = ratio === '16:9' ? 450 : 800
  const cols = steps.length === 4 ? 2 : Math.min(5, Math.ceil(Math.sqrt(steps.length)))
  const result = steps.flatMap(([name, duration, framing, movement, direction], k) => {
    const x = all.x + w / 2 + (k % cols) * (w + 72),
      y = all.y + all.h + 115 + h / 2 + Math.floor(k / cols) * (h + 110)
    const frame = item('frame', name, {
      x,
      y,
      w,
      h,
      duration,
      order: first + k,
      shot: { framing, movement, direction },
    })
    const m = Math.min(w, h),
      accent = color[k % color.length]
    const group = nano()
    const photo = refs[k % refs.length]
    const id = shotNo(first - 1 + k)
    const backing = item('shape', 'Backdrop ' + id, { x, y, w, h, color: '#202229', group })
    const picture: Item | undefined = photo
      ? {
          ...photo,
          id: nano(),
          x,
          y,
          w,
          h,
          rotation: 0,
          scale: 1,
          group,
          fit: 'cover' as const,
          locked: false,
          hidden: false,
          radius: 0,
          shadow: 0,
          opacity: 1,
        }
      : undefined
    if (which === 'Photo sequence' && picture) return [frame, picture]
    if (which === 'Cover reveal' && picture) {
      const source = d.sources.find((s) => s.id === photo.source)
      const sw = source?.width || w,
        sh = source?.height || h
      const fraction = [0.28, 0.5, 1, 1][k]
      const cropW = fraction * Math.min(1, (w * sh) / (h * sw)),
        cropH = fraction * Math.min(1, (h * sw) / (w * sh))
      if (k < 2) picture.sourceRect = [(1 - cropW) * (k ? 0.33 : 0.64), (1 - cropH) * 0.5, cropW, cropH]
      if (k === 2) picture.fit = 'contain'
      const name = title || d.name.split(' · ')[0]
      return [
        frame,
        backing,
        picture,
        ...(k === 3
          ? [
              item('shape', 'Tint', { x, y, w, h, color: '#151a26', opacity: 0.38 }),
              item('text', 'Title', {
                x,
                y,
                w: w * 0.88,
                h: h * 0.7,
                text: name,
                font: 'Anton',
                size: Math.min(w * 0.2, (w * 1.52) / Math.max(3, name.length)),
                color: '#fff8eb',
                align: 'center',
                leading: 1.1,
                weight: 400,
              }),
            ]
          : []),
      ]
    }
    if (picture) {
      // Reframe a repeated reference as an establishing shot, detail or close-up.
      const portion =
        framing === 'Detail'
          ? 0.23
          : framing === 'Close-up'
            ? 0.46
            : framing === 'Medium'
              ? 0.74
              : framing === 'Wide'
                ? 0.84
                : 1
      const [sx, sy, sw, sh] = photo.sourceRect || [0, 0, 1, 1]
      const u = [0.5, 0.79, 0.31, 0.53, 0.5, 0.5][k % 6]
      picture.sourceRect = [
        sx + sw * (1 - portion) * u,
        sy + sh * (1 - portion) * (k === 1 ? 0.68 : 0.5),
        sw * portion,
        sh * portion,
      ]
    }
    const margin = m * 0.088
    const label = (
      text: string,
      name: string,
      dy: number,
      size: number,
      color: string,
      font: Item['font'] = 'Space Grotesk Variable',
    ) =>
      item('text', name, {
        shotLabel: {
          frame: frame.id,
          field: name === 'Title' ? 'title' : name === 'Camera' ? 'camera' : 'time',
        },
        x,
        y: y - h / 2 + dy,
        w: w - margin * 2,
        h: size * 1.5,
        size,
        text,
        align: 'left',
        color,
        group,
        font,
        weight: font === 'IBM Plex Mono' ? 500 : 620,
      })
    return [
      frame,
      backing,
      ...(picture
        ? [
            picture,
            item('shape', 'Shade ' + id, {
              x,
              y,
              w,
              h,
              shotLabel: { frame: frame.id, field: 'shade' },
              group,
              color: '#10131c',
              opacity: 0.5,
            }),
          ]
        : []),
      label(id + '  /  ' + duration + 's', 'Shot number', margin * 1.42, m * 0.046, accent, 'IBM Plex Mono'),
      label(name, 'Title', h * 0.47, Math.min(m * 0.16, ((w - 2 * margin) * 1.55) / name.length), '#ffffff'),
      item('shape', 'Divider', {
        shotLabel: { frame: frame.id, field: 'divider' },
        x: x - w / 2 + margin + m * 0.082,
        y: y + h / 2 - margin - m * 0.114,
        w: m * 0.163,
        h: m * 0.012,
        group,
        color: accent,
      }),
      label(
        (framing + '  /  ' + movement).toUpperCase(),
        'Camera',
        h - margin * 1.25,
        m * 0.038,
        '#e6e4ed',
        'IBM Plex Mono',
      ),
    ]
  })
  return result
}
export function Templates({
  w,
  close,
  done,
}: { close: () => void; done: (items: Item[]) => void } & WorkProps) {
  const [ratio, shape] = useState<'16:9' | '9:16' | '1:1'>('16:9')
  const [title, name] = useState(w.d.name.split(' · ')[0])
  const selected = w.selected.filter((i) => i.type === 'image' && !i.hidden)
  const refs = selected.length ? selected : w.d.items.filter((i) => i.type === 'image' && !i.hidden)
  const [issue, warn] = useState('')
  function add(which: string) {
    const result = build(w.d, which, ratio, refs, title)
    if (result.length + w.d.items.length > 3000) {
      warn('Select fewer images. This would exceed the 3,000 object limit.')
      return
    }
    close()
    done(result)
  }
  return (
    <Modal close={close} title="Storyboard templates" subtitle="Add a sequence">
      <Tabs label="Storyboard aspect" value={ratio} options={['16:9', '9:16', '1:1']} set={shape} />
      <Help>
        Start below your board with editable shots.{' '}
        {refs.length
          ? 'Uses ' +
            refs.length +
            ' ' +
            (selected.length ? 'selected ' : '') +
            (refs.length === 1 ? 'image.' : 'images.')
          : 'Pin an image to use your own artwork in a template.'}
      </Help>
      <div className="bd-templates">
        {(
          [
            ['Song teaser', CassetteTape, 'Six shots · 15s'],
            ['Short film', Clapperboard, 'Six shots · 20s'],
            ['Photo sequence', Film, 'One shot per image · 3s each'],
            ['Cover reveal', ImagePlus, 'Four shots · 10s'],
          ] as const
        ).map(([label, Icon, detail], j) => (
          <button key={label} disabled={j >= 2 && !refs.length} onClick={() => add(label)}>
            <Icon size={22} />
            <span>
              <b>{label}</b>
              <small>{detail}</small>
            </span>
            <ArrowUpRight size={16} />
          </button>
        ))}
      </div>
      <label className="s-shot-field">
        Cover reveal title
        <input
          aria-label="Cover reveal title"
          value={title}
          maxLength={80}
          onChange={(e) => name(e.target.value)}
        />
      </label>
      {issue && <p role="alert">{issue}</p>}
    </Modal>
  )
}
