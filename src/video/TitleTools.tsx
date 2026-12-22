import { useMemo, useState } from 'react'
import { blank, lane } from '../suite/model'
import type { DeskProps } from './TimelineView'
import { LivePreview } from './LivePreview'
import { makeTitle, titleLooks } from './titles'

function Tile({ desk, name }: { name: string } & DeskProps) {
  const [play, set] = useState(false)
  const scene = useMemo(() => {
    const doc = blank('video', 1280, 720)
    doc.background = '#121318'
    doc.lanes = [lane('title', 'Titles')]
    doc.items = makeTitle(doc, name, 0, doc.lanes[0].id)
    const length = doc.items[0].duration
    return { doc, still: length * 0.55, length }
  }, [name])
  return (
    <button
      className="vx-tile"
      aria-label={'Add title ' + name}
      onClick={() => desk.addTitle(name)}
      onPointerEnter={() => set(true)}
      onPointerLeave={() => set(false)}
      onFocus={() => set(true)}
      onBlur={() => set(false)}
    >
      <LivePreview desk={desk} scene={scene} play={play} />
      <span>{name}</span>
    </button>
  )
}
export function TitleGallery({ desk }: DeskProps) {
  return (
    <div className="vx-tiles">
      {Object.keys(titleLooks).map((name) => (
        <Tile key={name} desk={desk} name={name} />
      ))}
    </div>
  )
}
