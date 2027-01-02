import type { Doc } from '../suite/model'
import type { WorkProps } from '../suite/workbench'
import Tour, { type Step } from './Tour'

type Look = { d: Doc; time: number }
const tool = (name: string) => [`[aria-label^="${name}"]`]
const finish = ['.s-bar-actions .s-action']
const added = (test: (i: Doc['items'][number]) => boolean) => (before: Look, now: Look) => {
  const had = new Set(before.d.items.map((i) => i.id))
  return now.d.items.some((i) => !had.has(i.id) && test(i))
}
const changed =
  (...fields: ('x' | 'y' | 'text' | 'duration' | 'offset' | 'start')[]) =>
  (before: Look, now: Look) => {
    const had = new Map(before.d.items.map((i) => [i.id, i]))
    return now.d.items.some((i) => {
      const old = had.get(i.id)
      // A text box grows while someone types in it, which isn't moving it.
      const typed = old?.text !== i.text && !fields.includes('text')
      return old && !typed && fields.some((f) => old[f] !== i[f])
    })
  }
const either =
  (...tests: ((a: Look, b: Look) => boolean)[]) =>
  (a: Look, b: Look) =>
    tests.some((t) => t(a, b))

function photo(d: Doc): Step<Look>[] {
  const words = d.items.some((i) => i.type === 'text')
  return [
    words
      ? {
          id: 'text',
          title: 'Make the words yours.',
          how: 'Double-click any text on the picture and type.',
          done: changed('text'),
        }
      : {
          id: 'text',
          title: 'Add some words.',
          how: 'Press T, then click where the words should go.',
          at: tool('Text  T'),
          done: added((i) => i.type === 'text'),
        },
    {
      id: 'move',
      title: 'Move something.',
      how: 'Press V, then drag anything on the picture.',
      at: tool('Move and resize'),
      done: changed('x', 'y'),
    },
    {
      id: 'paint',
      title: 'Paint on it.',
      how: 'Press B and draw. Your strokes go on their own layer.',
      at: tool('Brush'),
      done: (a, b) => {
        const count = (d: Doc) => d.items.reduce((n, i) => n + (i.strokes?.length || 0), 0)
        return count(b.d) > count(a.d)
      },
    },
    {
      id: 'end',
      title: 'That’s the idea.',
      how: 'Drop in your own pictures any time. Everything saves by itself, and Save or share makes a finished image.',
      at: finish,
    },
  ]
}
function video(d: Doc): Step<Look>[] {
  const words = d.items.some((i) => i.type === 'text')
  const play: Step<Look> = {
    id: 'play',
    title: 'Watch it.',
    how: 'Press Space to play, and again to stop.',
    at: ['.vm-play'],
    done: (a, b) => Math.abs(b.time - a.time) > 0.6,
  }
  const text: Step<Look> = {
    id: 'text',
    title: words ? 'Change the words.' : 'Add a title.',
    how: words
      ? 'Click a title in the timeline, then type new words in the panel on the right.'
      : 'Choose Add caption, then type your words in the panel on the right.',
    at: words ? ['.vt-rows'] : tool('Add caption'),
    done: either(
      changed('text'),
      added((i) => i.type === 'text' || i.type === 'caption'),
    ),
  }
  return [
    ...(d.items.length ? [play, text] : [text, play]),
    {
      id: 'trim',
      title: 'Change how long it lasts.',
      how: 'Drag the left or right edge of anything in the timeline.',
      at: ['.vt-rows'],
      done: changed('duration', 'offset'),
    },
    {
      id: 'end',
      title: 'You can edit.',
      how: 'Import your own clips, photos and music here. Everything saves by itself.',
      at: ['.vb-actions', '[aria-label="Import media"]'],
    },
  ]
}
function board(): Step<Look>[] {
  return [
    {
      id: 'note',
      title: 'Write something down.',
      how: 'Press N, then click an empty spot on the board.',
      at: tool('Note  N'),
      done: added((i) => i.type === 'note'),
    },
    {
      id: 'move',
      title: 'Move it around.',
      how: 'Press V, then drag the note anywhere.',
      at: tool('Select  V'),
      done: changed('x', 'y'),
    },
    {
      id: 'connect',
      title: 'Join two ideas.',
      how: 'Press C, then drag from one card to another.',
      at: tool('Connect'),
      done: added((i) => !!i.from),
    },
    {
      id: 'end',
      title: 'It’s your board now.',
      how: 'Drop in pictures, songs and links. Everything saves by itself.',
      at: tool('Pin images'),
    },
  ]
}
export default function VisualTour({ w }: WorkProps) {
  const { kind } = w.d
  const steps = kind === 'photo' ? photo(w.d) : kind === 'video' ? video(w.d) : board()
  return <Tour app={kind} steps={steps} look={() => ({ d: w.d, time: w.tools?.time?.() ?? 0 })} />
}
