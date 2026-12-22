import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, Play } from 'lucide-react'
import type { S } from '../ui'
import type { Project } from '../model'
import { timing } from '../conductor'
import { errorText } from '../suite/model'
import CodePanel from './CodePanel'
import { browserFiles } from './files'
import type { Draft, Host } from './session'

/** The Code panel of Music. */
export default function MusicCode({ s }: S) {
  const close = () => s.show('')
  const host: Host = {
    current: () => s.current.current,
    editable: () => !s.recording,
    files: browserFiles,
    add() {},
    commit(result) {
      const p = result.project as Project
      if (p !== s.current.current && !s.edit(p)) return false
      if (result.changes.length) s.tell('Done. ' + result.changes.length + (result.changes.length === 1 ? ' change' : ' changes') + '. Undo takes them back.')
      const track = s.current.current.tracks.find((t) => t.id === s.track.id) ?? s.current.current.tracks[0]
      if (track) s.choose(track)
      return true
    },
    tell: s.tell,
  }
  return (
    <CodePanel name={s.room || s.deviceId || 'music'} host={host} close={close} preview={(draft) => <Listen s={s} draft={draft} />} />
  )
}

const longest = 240
function Listen({ s, draft }: S & { draft: Draft }) {
  const song = draft.result.project as Project
  const [sound, play] = useState('')
  const [state, set] = useState('')
  const abort = useRef<AbortController | null>(null)
  const clear = () => {
    abort.current?.abort()
    play((url) => (url && URL.revokeObjectURL(url), ''))
    set('')
  }
  useEffect(() => clear, [song])
  async function render() {
    s.stop()
    clear()
    const job = (abort.current = new AbortController())
    set('Getting it ready…')
    try {
      const { engine } = await import('../audio')
      const end = Math.max(0, ...song.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)))
      if (!end) throw Error('There is nothing to play yet.')
      const to = Math.min(end, timing(song).advance(0, longest))
      const wav = await engine.render(song, {
        audition: { from: 0, to, most: longest },
        bits: 16,
        rate: 44100,
        signal: job.signal,
        onProgress: (v: number) => !job.signal.aborted && set('Getting it ready… ' + Math.round(v * 100) + '%'),
      })
      if (job.signal.aborted) return
      play(URL.createObjectURL(wav))
      set('')
    } catch (e) {
      if (!job.signal.aborted) set(errorText(e))
    }
  }
  return sound ? (
    <audio controls autoPlay src={sound} aria-label="The draft" />
  ) : (
    <div className="code-listen">
      <button type="button" className="s-secondary" disabled={state.startsWith('Getting')} onClick={render}>
        {state.startsWith('Getting') ? <LoaderCircle className="ask-rotate" size={14} /> : <Play size={14} />}
        Hear the draft
      </button>
      {state && <span role="status">{state}</span>}
    </div>
  )
}
