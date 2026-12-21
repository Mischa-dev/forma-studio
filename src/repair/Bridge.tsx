import { loopCore } from '../regionLoops'
import { useState } from 'react'
import { type DeskProps } from '../video/TimelineView'
import { unlocked } from '../video/timeline'
import { sourceEnd } from '../video/speed'
import type { S } from '../ui'
import { sourceBuffer } from '../audioBuffers'
import { sourceMap } from '../tempoEdits'
import { Modal } from '../suite/widgets'
import Lab from './Lab'

export function MusicRepair({ s }: S) {
  const [initial] = useState(() => ({ clip: s.clip && loopCore(s.clip), track: s.track }))
  const c = initial.clip,
    t = initial.track
  const close = () => s.show('')
  if (!c?.audio)
    return (
      <Modal title="Audio repair" close={close}>
        Select an audio region first.
      </Modal>
    )
  return (
    <Lab
      app="Music"
      close={close}
      source={{
        name: c.name,
        start: c.offset || 0,
        length: sourceMap(c, s.project.bpm).seconds(c.duration),
        steps: c.repair,
        open: () => sourceBuffer(new OfflineAudioContext(2, 1, 44100), c.audio!),
      }}
      apply={(list) => {
        const live = s.project.tracks.find((q) => q.id === t.id)?.clips.find((q) => q.id === c.id)
        if (!live || live.audio !== c.audio || JSON.stringify(c.repair) !== JSON.stringify(live.repair))
          throw Error('The source or its repairs changed. Reopen the region to keep both edits.')
        s.modClip(t, c, { repair: list.length ? list : undefined })
      }}
    />
  )
}
export function VideoRepair({ desk }: DeskProps) {
  const [i] = useState(desk.i)
  const close = () => desk.set({ sheet: undefined })
  const src = desk.d.sources.find((s) => s.id === i?.source)
  if (!i || !src || src.hasAudio === false)
    return (
      <Modal title="Audio repair" close={close}>
        Select a clip with sound first.
      </Modal>
    )
  return (
    <Lab
      app="Video"
      close={close}
      source={{
        name: i.name,
        start: i.offset,
        length: sourceEnd(i) - i.offset,
        steps: i.repair,
        open: async () => {
          if (src.duration > 600) throw Error('Choose a source up to 10 minutes long.')
          return desk.w.media.audio(src)
        },
      }}
      apply={(list) => {
        const live = desk.d.items.find((q) => q.id === i.id)
        if (
          !live ||
          !unlocked(desk.d, live) ||
          live.source !== i.source ||
          JSON.stringify(i.repair) !== JSON.stringify(live.repair)
        )
          throw Error('The source or its repairs changed. Reopen the clip to keep both edits.')
        desk.s.patch(live.id, { repair: list.length ? list : undefined }, 'Repair clip audio')
      }}
    />
  )
}
