import type { Project } from '../model'
import type { S } from '../ui'
import Tour, { type Step } from './Tour'

type Look = { p: Project; playing: boolean }
const clips = (p: Project) => p.tracks.flatMap((t) => t.clips)

function plan(p: Project): Step<Look>[] {
  const add: Step<Look> = {
    id: 'add',
    title: 'Add a sound.',
    how: 'Find one you like in Sounds, then press its + to put it in the song.',
    at: ['.sounds-list', '[aria-label^="Sound library"]'],
    done: (a, b) => b.p.tracks.length > a.p.tracks.length || clips(b.p).length > clips(a.p).length,
  }
  const play: Step<Look> = {
    id: 'play',
    title: 'Hear it.',
    how: 'Press Space to play, and again to stop.',
    at: ['button.play'],
    done: (_, b) => b.playing,
  }
  return [
    ...(clips(p).length ? [play, add] : [add, play]),
    {
      id: 'loop',
      title: 'Make a part longer.',
      how: 'At the end of a block, drag the top corner to loop it or the bottom corner to stretch it out.',
      at: ['.clip.selected', '.clip'],
      done: (a, b) => {
        const had = new Map(clips(a.p).map((c) => [c.id, c]))
        return clips(b.p).some((c) => {
          const old = had.get(c.id)
          return old && (old.duration !== c.duration || old.loop !== c.loop)
        })
      },
    },
    {
      id: 'end',
      title: 'You’re making music.',
      how: 'Press R to record yourself, or B for more sounds. Everything saves by itself.',
    },
  ]
}
export default function MusicTour({ s }: S) {
  return (
    <Tour app="studio" steps={plan(s.project)} look={() => ({ p: s.current.current, playing: s.playing })} />
  )
}
