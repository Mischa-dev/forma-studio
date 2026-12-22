import { themed } from '../look/look'
import { useEffect, useState, useRef, useSyncExternalStore } from 'react'
import {
  MonitorPlay,
  ArrowRightLeft,
  Plus,
  Trash2,
  HardDrive,
  Search,
  Image,
  AudioLines,
  Upload,
  Mic,
  Square,
  Activity,
  Type,
  Captions,
  Play,
  PanelLeftClose,
  Film,
} from 'lucide-react'
import { type Source, isMatte, motions, timecode, sizeText, errorText } from '../suite/model'
import { anyFile } from '../fileKinds'
import { startMic } from '../microphone'
import { type Command, IconButton, Help, Group, Tabs, Modal, Num, cx } from '../suite/widgets'
import { type DeskProps, mimeDrag } from './TimelineView'
import { type Desk } from './Desk'
import { FootagePanel } from './FootagePanel'

function Preview({
  src,
  span,
  desk,
  close,
}: { src: Source; span?: { a: number; b: number }; close: () => void } & DeskProps) {
  const [url, set] = useState(''),
    [a, start] = useState(span?.a || 0),
    [b, end] = useState(span?.b || src.duration)
  const [pos, seek] = useState(0)
  const ref = useRef<HTMLVideoElement | null>(null)
  useEffect(() => {
    let alive = true
    desk.player.pause()
    desk.player.proxies
      .url(src)
      .then((url) => {
        if (alive) set(url)
      })
      .catch((e) => desk.s.tell(errorText(e)))
    return () => {
      alive = false
    }
  }, [src.id])
  function place(where: 'playhead' | 'append' | 'insert' | 'overwrite') {
    desk.place(
      src,
      where === 'append' ? undefined : desk.time,
      undefined,
      where === 'overwrite' ? 'overwrite' : where === 'insert',
      src.duration ? { a, b } : undefined,
    )
    close()
  }
  return (
    <Modal title={src.name} subtitle="SOURCE MONITOR" close={close} width={625}>
      {url && (
        <div className="vb-preview">
          {src.duration ? (
            <video
              ref={ref}
              src={url}
              controls
              playsInline
              onLoadedMetadata={(e) => {
                if (span) e.currentTarget.currentTime = span.a
              }}
              onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
            />
          ) : (
            <img src={url} alt={src.name} />
          )}
        </div>
      )}
      <Help>
        {[
          src.width ? src.width + ' × ' + src.height : 'Audio',
          src.mime.split('/')[1].toUpperCase(),
          sizeText(src.bytes),
        ].join('  ·  ')}
      </Help>
      {!!src.duration && (
        <>
          <div className="s-grid2">
            <Num
              label="Source in"
              min={0}
              max={Math.max(0, b - 0.02)}
              step={0.01}
              unit="s"
              value={a}
              set={(n) => {
                start(n)
                if (ref.current) ref.current.currentTime = n
              }}
            />
            <Num
              label="Source out"
              min={Math.min(src.duration, a + 0.02)}
              max={src.duration}
              step={0.01}
              unit="s"
              value={b}
              set={(n) => {
                end(n)
                if (ref.current) ref.current.currentTime = n
              }}
            />
          </div>
          <div className="s-strip">
            <button className="s-chip grow" onClick={() => start(Math.min(pos, Math.max(0, b - 0.02)))}>
              Set in
            </button>
            <span className="s-meta">{timecode(pos, desk.d.fps)}</span>
            <button
              className="s-chip grow"
              onClick={() => end(Math.max(pos, Math.min(a + 0.02, src.duration)))}
            >
              Set out
            </button>
          </div>
        </>
      )}
      <Help>
        Insert shifts this track. Overwrite replaces its unlocked clips inside the new span. At playhead
        layers the clip.
      </Help>
      <div className="s-grid2">
        <button className="s-secondary grow" onClick={() => place('append')}>
          Append
        </button>
        <button className="s-secondary grow" onClick={() => place('insert')}>
          Insert
        </button>
        <button className="s-secondary grow" onClick={() => place('overwrite')}>
          Overwrite
        </button>
        <button className="s-action grow" onClick={() => place('playhead')}>
          At playhead
        </button>
      </div>
    </Modal>
  )
}
import { TitleGallery } from './TitleTools'
import { titleLooks } from './titles'
export function titleCommands(desk: Desk): Command[] {
  return [
    { name: 'Text', icon: Type, run: () => desk.newGraphic('text') },
    { name: 'Caption', icon: Captions, run: () => desk.newGraphic('caption') },
    { name: 'Shape', icon: Square, run: () => desk.newGraphic('shape') },
    ...motions.map((m) => ({
      name: m[0].toUpperCase() + m.slice(1),
      icon: Activity,
      run: () => desk.newGraphic('motion', m),
    })),
  ]
}
export function Voiceover({ desk }: DeskProps) {
  const [live, record] = useState(false),
    [pending, wait] = useState(false)
  const capture = useRef<Awaited<ReturnType<typeof startMic>> | undefined>(undefined),
    at = useRef(0)
  const alive = useRef(true)
  useEffect(() => {
    const cleanup = () => {
      capture.current?.cancel()
      capture.current = undefined
    }
    const warn = (e: BeforeUnloadEvent) => {
      if (capture.current) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', warn)
    window.addEventListener('pagehide', cleanup)
    return () => {
      alive.current = false
      cleanup()
      window.removeEventListener('beforeunload', warn)
      window.removeEventListener('pagehide', cleanup)
    }
  }, [])
  async function start() {
    if (pending) return
    try {
      wait(true)
      desk.player.pause()
      const mic = await startMic()
      if (!alive.current) {
        mic.cancel()
        return
      }
      at.current = desk.time
      capture.current = mic
      mic.start()
      record(true)
      if (at.current < desk.player.duration) void desk.player.play()
    } catch (e) {
      desk.s.tell(errorText(e))
      capture.current?.cancel()
      capture.current = undefined
    } finally {
      wait(false)
    }
  }
  async function stop() {
    const mic = capture.current
    if (!mic) return
    capture.current = undefined
    record(false)
    desk.player.pause()
    await desk.s.task('Adding narration…', async () => {
      const b = await mic.stop()
      const f = new File(
        [b],
        'Voiceover ' +
          new Date().toLocaleTimeString() +
          '.' +
          (b.type.startsWith('audio/mp4') ? 'm4a' : 'webm'),
        { type: b.type },
      )
      const tracks = desk.d.lanes.filter((l) => l.type === 'audio')
      if (tracks.every((l) => l.locked || desk.d.items.some((x) => x.lane === l.id))) desk.addTrack('audio')
      await desk.addSources([f], { x: at.current, y: 0 })
    })
  }
  return (
    <IconButton
      label={live ? 'Stop voiceover' : 'Record voiceover'}
      icon={live ? Square : Mic}
      disabled={pending}
      cls={live ? 'vb-recording' : ''}
      run={() => (live ? stop() : start())}
    >
      {live ? 'Stop' : <span className="vt-long">Voiceover</span>}
    </IconButton>
  )
}
export default function MediaBin({ desk }: DeskProps) {
  const [tab, show] = useState<'Media' | 'Graphics'>('Media'),
    [preview, watch] = useState<Source>(),
    [span, reach] = useState<{ a: number; b: number }>(),
    [query, search] = useState('')
  const state = useSyncExternalStore(desk.subscribe, desk.snapshot)
  const [, refresh] = useState(0)
  const { s, d, player: p } = desk
  useEffect(() => {
    let last = 0
    return p.subscribe(() => {
      const n = p.snapshot().serial
      if (last !== n) {
        last = n
        refresh(n)
      }
    })
  }, [])
  const selected = d.sources.find((a) => a.id === state.source)
  const sourceRef = useRef<HTMLInputElement>(null)
  const media = d.sources.filter((src) => !isMatte(src))
  const shown = media.filter((src) => src.name.toLowerCase().includes(query.trim().toLowerCase()))
  const pick = () => sourceRef.current?.click()
  const bring = (files: File[]) =>
    void desk.w.bring(files, undefined, undefined, (ready) =>
      desk.addSources(ready, undefined, undefined, true),
    )
  return (
    <div
      className="vb-bin"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (e.dataTransfer.files.length) bring([...e.dataTransfer.files])
      }}
    >
      <input
        type="file"
        accept={anyFile}
        multiple
        ref={sourceRef}
        hidden
        onChange={(e) => {
          const files = [...(e.target.files || [])]
          e.target.value = ''
          bring(files)
        }}
      />
      <div className="s-section-tabs">
        <Tabs value={tab} options={['Media', 'Graphics']} set={show} label="Source panel" />
        <IconButton
          icon={PanelLeftClose}
          label="Close media bin"
          run={() => desk.set({ showBin: false })}
          cls="vb-close"
          size={14}
        />
      </div>
      {tab === 'Media' ? (
        <>
          <div className="vb-actions">
            <div className="s-strip">
              <button className="s-secondary grow" onClick={pick}>
                <Upload size={14} /> Import
              </button>
              <IconButton icon={HardDrive} label="Open shelf" run={() => desk.w.show('shelf')} />
              <IconButton
                icon={MonitorPlay}
                label="Playback proxies"
                run={() => desk.set({ sheet: 'proxies' })}
              />
            </div>
            <div className="s-find">
              <Search size={14} />
              <input
                type="search"
                aria-label="Search sources"
                placeholder="Search your footage"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </div>
          </div>
          <div className="s-scroll">
            <FootagePanel
              desk={desk}
              query={query}
              open={(src, span) => {
                reach(span)
                watch(src)
              }}
            />
            <div className="vb-media">
              {shown.map((src) => {
                const icon = src.mime.startsWith('audio/')
                  ? AudioLines
                  : src.mime.startsWith('image/')
                    ? Image
                    : Film
                const Icon = icon
                const thumb = p.thumbs.get(src.id)?.[0] || desk.w.media.thumbs.get(src.id)
                const peaks = p.peaks.get(src.id) || src.peaks
                return (
                  <div key={src.id} className={cx('vb-card', src === selected && 'on')}>
                    <button
                      className="vb-preview-button"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(mimeDrag, src.id)
                        e.dataTransfer.effectAllowed = 'copy'
                      }}
                      onClick={() => desk.set({ source: src.id })}
                      onDoubleClick={() => watch(src)}
                      title={src.name + ' · Double-click to preview'}
                      aria-label={'Select source ' + src.name}
                    >
                      <span className="vb-art">
                        {thumb ? (
                          <img draggable={false} src={thumb} alt="" />
                        ) : peaks ? (
                          <svg viewBox="0 0 130 64" preserveAspectRatio="none">
                            {Array.from({ length: 63 }, (_, k) => {
                              const a = peaks[Math.floor((k / 63) * peaks.length)] * 25
                              return (
                                <path
                                  key={k}
                                  d={'M' + (k * 2 + 2) + ' ' + (32 - a) + 'v' + 2 * a}
                                  stroke={themed('#72dbc6')}
                                  strokeWidth={1.35}
                                />
                              )
                            })}
                          </svg>
                        ) : (
                          <Icon />
                        )}
                        {p.proxies.inUse(src) && <span className="vb-proxy">PROXY</span>}
                        <small>{src.duration ? timecode(src.duration, d.fps, false) : 'STILL'}</small>
                      </span>
                      <span className="vb-name">
                        <Icon size={12} />
                        <span>{src.name}</span>
                      </span>
                    </button>
                    <button
                      className="vb-append"
                      title="Append to timeline"
                      aria-label={'Append ' + src.name}
                      onClick={() => desk.place(src)}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                )
              })}
            </div>
            {!shown.length && (
              <div className="s-pad">
                <Help>
                  {query
                    ? 'No file has that name.'
                    : 'Drop media here to build your bin. Double-click an item to trim it before placing it.'}
                </Help>
              </div>
            )}
          </div>
          {selected ? (
            <div className="vb-selection">
              <b>{selected.name}</b>
              <Help>
                {sizeText(selected.bytes)}
                {selected.width ? ' · ' + selected.width + ' × ' + selected.height : ''}
              </Help>
              <div className="s-strip">
                <button className="s-chip grow" onClick={() => watch(selected)}>
                  <Play size={12} /> Source
                </button>
                <button className="s-chip" onClick={() => desk.place(selected, desk.time)}>
                  Place
                </button>
                <IconButton
                  icon={ArrowRightLeft}
                  size={14}
                  label="Replace this source"
                  run={() => desk.w.replace(selected.id)}
                />
                <IconButton
                  icon={Trash2}
                  size={14}
                  label="Remove unused source"
                  run={() => desk.removeSource(selected)}
                />
              </div>
            </div>
          ) : (
            <div className="vb-foot">{media.length} assets · Drag to a track</div>
          )}
        </>
      ) : (
        <div className="s-scroll">
          <Group title="Animated titles" always>
            <TitleGallery desk={desk} />
          </Group>
          <Group title="Titles & shapes" always>
            {titleCommands(desk)
              .slice(0, 3)
              .map(({ name, run, icon: Icon }) => (
                <button key={name} className="s-chip" onClick={run}>
                  {Icon && <Icon size={15} />}
                  {name}
                </button>
              ))}
            <button className="s-chip" onClick={desk.captions}>
              <Captions size={15} /> Lyrics & captions
            </button>
            <button className="s-chip" onClick={() => desk.w.pick('.srt,.vtt,.lrc')}>
              Import SRT / VTT / LRC
            </button>
          </Group>
          <Group title="Motion" always>
            <Help>Use the soundtrack to drive a visualizer, or animate graphics with the project tempo.</Help>
            <div className="vb-graphics">
              {titleCommands(desk)
                .slice(3)
                .map(({ name, run }, k) => (
                  <button key={name} onClick={run}>
                    <span>
                      {k > 6 ? (
                        <b>{k === 7 ? '01:24' : '10'}</b>
                      ) : (
                        <svg viewBox="0 0 88 50">
                          {Array.from({ length: 18 }, (_, j) => {
                            const a = j * 4.3 + 6,
                              b = 12 + Math.sin(j * 0.58) * 8
                            return k === 2 || k === 3 ? (
                              <ellipse
                                key={j}
                                cx="44"
                                cy="25"
                                rx={k === 2 ? j + 4 : 21}
                                ry={k === 2 ? j + 4 : 9}
                                transform={'rotate(' + j * 10 + ' 44 25)'}
                                fill="none"
                                stroke="currentColor"
                                strokeWidth=".8"
                              />
                            ) : k === 5 ? (
                              <circle key={j} cx={a} cy={b * 2} r={(j % 3) + 1} fill="currentColor" />
                            ) : k === 1 || k === 4 ? (
                              <path
                                key={j}
                                d={'M 3 25 Q 24 ' + (b - 25) + ' 44 25 T 85 ' + (15 + j)}
                                fill="none"
                                stroke="currentColor"
                                strokeWidth=".7"
                              />
                            ) : (
                              <path
                                key={j}
                                d={'M' + a + ' ' + (k === 0 ? 43 : 25 + b * 0.75) + 'v' + -b * 1.5}
                                stroke="currentColor"
                                strokeWidth="2.6"
                              />
                            )
                          })}
                        </svg>
                      )}
                    </span>
                    {name}
                  </button>
                ))}
            </div>
          </Group>
        </div>
      )}
      {preview && (
        <Preview
          desk={desk}
          src={preview}
          span={preview.duration ? span : undefined}
          close={() => {
            watch(undefined)
            reach(undefined)
          }}
        />
      )}
    </div>
  )
}
