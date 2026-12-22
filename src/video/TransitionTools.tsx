import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { type Item, blank, item } from '../suite/model'
import { canvas } from '../suite/media'
import { Group, Help, Num, Reset, Tabs, cx } from '../suite/widgets'
import type { DeskProps } from './TimelineView'
import { type Scene, LivePreview } from './LivePreview'
import { type Transition, catalog, kindOf, transitionName } from './transitions'
import { cuts, join, joinLength, neighbours } from './joins'

function scenery(sky: [string, string], land: string, sun: string, x: number) {
  const c = canvas(352, 200),
    ctx = c.getContext('2d')!
  const g = ctx.createLinearGradient(0, 0, 0, 200)
  g.addColorStop(0, sky[0])
  g.addColorStop(1, sky[1])
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 352, 200)
  ctx.fillStyle = sun
  ctx.beginPath()
  ctx.arc(x, 78, 30, 0, 7)
  ctx.fill()
  ctx.fillStyle = land
  ctx.beginPath()
  ctx.moveTo(0, 200)
  ctx.lineTo(0, 150)
  ctx.quadraticCurveTo(90, 95, 190, 150)
  ctx.quadraticCurveTo(270, 185, 352, 130)
  ctx.lineTo(352, 200)
  ctx.fill()
  return c
}
let pictures: HTMLCanvasElement[] | undefined
const scenes = new Map<Transition, Scene>()
function sceneFor(name: Transition): Scene {
  const known = scenes.get(name)
  if (known) return known
  pictures ??= [
    scenery(['#2a3f8f', '#8f7fe0'], '#1a2358', '#ffe9c4', 100),
    scenery(['#ff9b62', '#ffd9a0'], '#a63f4f', '#fff8e8', 250),
  ]
  const doc = blank('video', 352, 200),
    lane = doc.lanes[2].id,
    kind = kindOf(name),
    cut = kind === 'cut'
  const base = { x: 176, y: 100, w: 352, h: 200, lane }
  const a = item('image', 'A', {
    ...base,
    duration: cut ? 0.8 : 1.3,
    ...(kind !== 'over' ? { transitionOut: name, fadeOut: cut ? 0.4 : 0.9 } : {}),
  })
  const b = item('image', 'B', {
    ...base,
    start: cut ? 0.8 : 0.4,
    duration: 1.4,
    transitionIn: name,
    fadeIn: cut ? 0.4 : 0.9,
  })
  doc.items = [a, b]
  const scene = {
    doc,
    media: new Map([
      [a.id, pictures[0]],
      [b.id, pictures[1]],
    ]),
    still: cut ? 0.66 : 0.82,
    length: 1.7,
  }
  scenes.set(name, scene)
  return scene
}
function Tile({
  desk,
  name,
  on,
  run,
}: { name: Exclude<Transition, 'none'>; on: boolean; run: () => void } & DeskProps) {
  const [play, set] = useState(false)
  const scene = useMemo(() => sceneFor(name), [name])
  return (
    <button
      className={cx('vx-tile', on && 'on')}
      aria-pressed={on}
      onClick={run}
      onPointerEnter={() => set(true)}
      onPointerLeave={() => set(false)}
      onFocus={() => set(true)}
      onBlur={() => set(false)}
    >
      <LivePreview desk={desk} scene={scene} play={play} />
      <span>{transitionName(name)}</span>
    </button>
  )
}
const places = ['Start', 'End', 'Both'] as const
export function TransitionTools({ desk, i }: { i: Item } & DeskProps) {
  const { d, s } = desk
  const asked = useSyncExternalStore(desk.subscribe, desk.snapshot).transitions
  const [place, at] = useState<(typeof places)[number]>('Start')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!asked) return
    at('Start')
    box.current?.scrollIntoView({ block: 'start' })
  }, [asked])
  const { before, after } = neighbours(d, i)
  const start = {
    other: before,
    name: i.transitionIn || 'none',
    time: before ? joinLength(before, i) : i.fadeIn || 0,
  }
  // Over a cut, the second clip carries the transition for both.
  const end = {
    other: after,
    name: (after ? after.transitionIn : i.transitionOut) || 'none',
    time: after ? joinLength(i, after) : i.fadeOut || 0,
  }
  function put(where: 'Start' | 'End', name: Transition, seconds: number, group = '') {
    const doc = s.doc,
      clip = doc.items.find((q) => q.id === i.id)
    if (!clip) return
    const { before, after } = neighbours(doc, clip),
      other = where === 'Start' ? before : after
    if (other) {
      const pair = where === 'Start' ? [other.id, i.id] : [i.id, other.id]
      const result = join(doc, pair[0], pair[1], name, seconds)
      s.edit(result.doc, 'Transition', group)
      if (result.moved)
        s.tell(
          'There was no spare footage at this cut, so later clips on this track moved ' +
            result.moved.toFixed(2) +
            ' s earlier.',
        )
      return
    }
    const time = name === 'none' ? 0 : Math.min(clip.duration, seconds)
    s.patch(
      i.id,
      where === 'Start' ? { transitionIn: name, fadeIn: time } : { transitionOut: name, fadeOut: time },
      'Transition',
      group,
    )
  }
  const attempt = (fn: () => void) => {
    s.begin()
    try {
      fn()
    } catch (e) {
      s.tell((e as Error).message)
    } finally {
      s.end()
    }
  }
  const now = place === 'End' ? end : start
  const shown = (['Start', 'End'] as const).filter((v) => place === 'Both' || place === v)
  const choose = (name: Transition) =>
    attempt(() => {
      for (const v of shown) {
        const old = v === 'Start' ? start : end
        put(v, name, (old.name !== 'none' && old.time) || Math.min(0.6, i.duration * 0.4))
      }
    })
  const pairs = i.lane ? cuts(d, i.lane) : []
  return (
    <div ref={box}>
      <Group
        key={asked}
        title="Transitions"
        initial={!!asked}
        trail={
          <Reset
            label="Reset transitions"
            run={() =>
              attempt(() => {
                put('Start', 'none', 0)
                put('End', 'none', 0)
              })
            }
          />
        }
      >
        <Tabs label="Transition place" options={places} value={place} set={at} />
        {shown.map((v) => {
          const { name, time, other } = v === 'Start' ? start : end
          return (
            <div key={v} className="vi-transition">
              <span className="vx-now">
                <b>{transitionName(name)}</b>
                {other
                  ? v === 'Start'
                    ? ' from ' + other.name
                    : ' into ' + other.name
                  : v === 'Start'
                    ? ' at the start'
                    : ' at the end'}
              </span>
              {name !== 'none' && (
                <Num
                  label={v === 'Start' ? 'In duration' : 'Out duration'}
                  unit="s"
                  step={0.05}
                  min={0.05}
                  max={i.duration}
                  value={time}
                  set={(n) => attempt(() => put(v, name, n))}
                />
              )}
            </div>
          )
        })}
        <div className="vx-gallery">
          {catalog.map((g) => (
            <section key={g.group} aria-label={g.group}>
              <h4>{g.group}</h4>
              <div className="vx-tiles">
                {g.items.map(([name]) => (
                  <Tile key={name} desk={desk} name={name} on={now.name === name} run={() => choose(name)} />
                ))}
              </div>
            </section>
          ))}
        </div>
        {pairs.length > 1 && now.name !== 'none' && (
          <button
            className="s-chip"
            onClick={() =>
              attempt(() => {
                let doc = s.doc,
                  moved = 0
                for (const [a, b] of pairs) {
                  const next = join(doc, a.id, b.id, now.name, now.time)
                  doc = next.doc
                  moved += next.moved
                }
                s.edit(doc, 'Transition on every cut')
                s.tell(
                  transitionName(now.name) +
                    ' on ' +
                    pairs.length +
                    ' cuts' +
                    (moved ? '. The track is ' + moved.toFixed(1) + ' s shorter.' : ''),
                )
              })
            }
          >
            Use {transitionName(now.name)} on every cut of this track
          </button>
        )}
        <Help>
          Where clips touch, one choice covers both sides of the cut. Fast moves and digital looks work on any
          cut. The others overlap the clips, using spare footage where there is some.
        </Help>
      </Group>
    </div>
  )
}
