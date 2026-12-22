import { useEffect, useRef, useState } from 'react'
import { RefreshCw, SquareArrowOutUpRight, Video, LoaderCircle } from 'lucide-react'
import type { S } from './ui'
import { uid, clamp, type Marker, type PictureLink } from './model'
import { timing } from './conductor'
import { Help, Modal, Tabs, IconButton } from './suite/widgets'
import { type Reference, type Mark, errorText, nano } from './suite/model'
import { toShelf, linkPicture } from './suite/storage'
import { projects, type Available, renderReference } from './suite/links'
import { ProjectPicker, openLink } from './suite/LinksPanel'
import { ProjectThumb } from './suite/ProjectThumb'

export default function ScoreLink({ s, close }: S & { close: () => void }) {
  const picture = s.project.picture
  const video = picture?.video
  const [list, set] = useState<Available[]>([]),
    [ready, loaded] = useState(false)
  const [mode, tab] = useState<'Linked video' | 'Choose video'>(video ? 'Linked video' : 'Choose video')
  const [busy, show] = useState(''),
    [error, warn] = useState(''),
    [copy, cues] = useState(false)
  const task = useRef<AbortController | null>(null)
  const source = video && list.find((a) => a.id === video.id)
  const update = source && source.version !== video?.version
  const current = useRef(0)
  async function refresh() {
    const n = ++current.current
    try {
      const rows = await projects()
      if (n === current.current) set(rows.filter((q) => q.kind === 'video'))
    } catch (e) {
      if (n === current.current) warn(errorText(e))
    } finally {
      if (n === current.current) loaded(true)
    }
  }
  useEffect(() => {
    void refresh()
    const onFocus = () => {
      if (!task.current) void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      ++current.current
      window.removeEventListener('focus', onFocus)
      task.current?.abort()
    }
  }, [])
  function withCues(next: PictureLink, marks: Mark[]) {
    const p = s.current.current
    const map = timing(p),
      markers: Marker[] = [...(p.markers || [])]
    for (const m of marks) {
      const t = m.at + next.start
      if (t < 0 || m.at >= next.duration) continue
      const beat = map.beat(t),
        name = m.name.slice(0, 180)
      if (markers.some((x) => x.name === name && Math.abs(x.beat - beat) < 0.0001)) continue
      if (beat > 32768 || markers.length >= 1024)
        throw Error('Not enough marker space. Uncheck the cue option to link only the movie.')
      markers.push({ id: uid(), beat, name, color: m.color })
    }
    return markers.sort((a, b) => a.beat - b.beat)
  }
  async function link(input: Reference) {
    if (task.current) return
    const ctrl = (task.current = new AbortController())
    warn('')
    try {
      if (s.grid || s.recording) throw Error('Finish recording and close Live grid to link a movie.')
      if (s.playing) s.stop()
      show('Preparing monitor video…')
      const { file, project, sequence } = await renderReference(input, ctrl.signal, show, true)
      if (!sequence) throw Error('Choose a video sequence.')
      ctrl.signal.throwIfAborted()
      const { fps, duration } = sequence
      const same = picture && picture.video?.id === project.id && picture.video.version === project.version
      const next: PictureLink = {
        id: same ? picture.id : nano(),
        fps,
        duration,
        start: clamp(picture?.start || 0, -duration, 86400),
        video: { id: project.id, version: project.version },
      }
      if (timing(s.current.current).beat(next.start + duration) > 32768)
        throw Error('This movie is too long for the current song tempo.')
      show('Saving the monitor copy…')
      const item = await toShelf(file, file.name, 'video')
      await linkPicture(next.id, item.id)
      ctrl.signal.throwIfAborted()
      if (JSON.stringify(s.current.current.picture) !== JSON.stringify(picture))
        throw Error('The picture link changed during rendering. Reopen the link to use the new timing.')
      const markers = copy ? withCues(next, sequence.cues) : undefined
      if (!same || (markers && markers.length !== (s.current.current.markers?.length || 0))) {
        s.patch({ picture: next, ...(markers ? { markers } : {}) })
      }
      s.showPicture(true)
      s.refreshPicture()
      s.tell(same ? 'Monitor copy ready on this device.' : 'Video linked. The picture follows your playhead.')
      close()
    } catch (e) {
      warn(ctrl.signal.aborted ? 'Render cancelled.' : errorText(e))
    } finally {
      task.current = null
      show('')
    }
  }
  return (
    <Modal
      title="Score to picture"
      subtitle="FORMA  /  MUSIC"
      width={720}
      close={() => (busy ? task.current?.abort() : close())}
    >
      {busy ? (
        <>
          <div className="mb-file">
            <LoaderCircle />
            <span>{busy}</span>
          </div>
          <button className="s-chip" onClick={() => task.current?.abort()}>
            Cancel render
          </button>
        </>
      ) : (
        <>
          <div className="s-strip">
            <div className="grow">
              {video ? (
                <Tabs
                  value={mode}
                  options={['Linked video', 'Choose video']}
                  label="Picture source"
                  set={tab}
                />
              ) : (
                <Help>Choose a sequence to play alongside this arrangement.</Help>
              )}
            </div>
            <IconButton label="Check for updates" icon={RefreshCw} run={() => void refresh()} />
          </div>
          <Help>
            Each device renders a local monitor copy. Sharing this song keeps the video private. Share both
            projects to work on the same cut.
          </Help>
          <label className="s-strip">
            <input type="checkbox" checked={copy} onChange={(e) => cues(e.target.checked)} />
            Copy video cue names and times into this song
          </label>
          {copy && (
            <Help>
              People who can open the song will see these markers. Existing song markers stay in place.
            </Help>
          )}
          {!ready ? (
            <Help>Opening Video projects…</Help>
          ) : mode === 'Choose video' ? (
            <>
              {picture && (
                <Help>
                  Choosing a new sequence replaces the current picture link for the whole song and keeps the
                  sync offset.
                </Help>
              )}
              <ProjectPicker target="studio" link={link} list={list} />
            </>
          ) : source ? (
            <div className="lr-attached">
              <ProjectThumb row={source} />
              <div>
                <strong>{source.name}</strong>
                <small data-changed={!!update}>{update ? 'Update available' : 'Current version'}</small>
                <small>
                  {picture!.fps} fps · {picture!.duration.toFixed(2)} s
                </small>
              </div>
              <div className="s-strip">
                <button
                  className="s-action"
                  onClick={() =>
                    void link({ id: source.id, version: source.version, kind: 'video', mode: 'movie' })
                  }
                >
                  {update ? <RefreshCw size={14} /> : <Video size={14} />}
                  {update ? 'Update picture' : 'Build on this device'}
                </button>
                <IconButton
                  label="Open Video project"
                  icon={SquareArrowOutUpRight}
                  run={() => openLink(source)}
                />
              </div>
            </div>
          ) : (
            <Help>
              The original video is unavailable. Ask its owner for access or link a different sequence. Your
              existing monitor copy stays on this device.
            </Help>
          )}
          {update && mode === 'Linked video' && (
            <Help>
              Updating changes timing for everyone in the song. Each collaborator can build the new copy on
              their own device.
            </Help>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Modal>
  )
}
