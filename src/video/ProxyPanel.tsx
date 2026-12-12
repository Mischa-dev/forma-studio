import { useState, useSyncExternalStore } from 'react'
import {
  FileVideo,
  Trash2,
  X,
  ChevronRight,
  Film,
  LoaderCircle,
  HardDrive,
  Check,
  CopyPlus,
  RefreshCw,
  MonitorPlay,
} from 'lucide-react'
import { home } from '../home'
import { sizeText, timecode } from '../suite/model'
import { Modal, Help, IconButton, Tabs } from '../suite/widgets'
import type { Desk } from './Desk'
import { type ProxySize, proxyBudget, proxySizes } from './proxyData'
import { usePlayer } from './Player'
import './proxies.css'

export default function ProxyPanel({ desk }: { desk: Desk }) {
  const player = desk.player,
    bank = player.proxies
  const info = useSyncExternalStore(bank.subscribe, bank.snapshot)
  const { quality } = usePlayer(player)
  const [size, pick] = useState<ProxySize>(640)
  const videos = desk.d.sources.filter((s) => s.mime.startsWith('video/'))
  const missing = videos.filter((s) => !bank.file(s) && s.id !== info.busy && !bank.queued(s))
  const total = videos.reduce((n, s) => n + (bank.file(s)?.blob.size || 0), 0)
  const enabled = quality < 16384 && info.enabled
  function choose(v: 'Originals' | 'Proxies') {
    if (v === 'Proxies' && quality === 16384) player.quality(960)
    bank.toggle(v === 'Proxies')
  }
  function close() {
    desk.set({ sheet: undefined })
  }
  return (
    <Modal title="Playback proxies" width={746} subtitle="FORMA / VIDEO" cls="pv-sheet" close={close}>
      <div className="pv-mode">
        <MonitorPlay size={25} />
        <div>
          <strong>{enabled && info.count ? 'Using proxies' : 'Playing originals'}</strong>
          <Help>
            {enabled
              ? 'Uses a smaller copy for playback when available.'
              : 'Switch to Proxies to use existing playback copies.'}
          </Help>
        </div>
        <Tabs
          label="Playback source"
          value={enabled ? 'Proxies' : 'Originals'}
          options={['Originals', 'Proxies']}
          set={choose}
        />
      </div>
      <div className="pv-controls">
        <label>
          Long edge
          <select aria-label="Proxy size" value={size} onChange={(e) => pick(+e.target.value as ProxySize)}>
            {proxySizes.map((x) => (
              <option key={x} value={x}>
                {x} px
              </option>
            ))}
          </select>
        </label>
        <span>
          {info.count} of {videos.length} ready{total > 0 && ' · ' + sizeText(total)}
        </span>
        <button
          className="s-secondary"
          disabled={!missing.length}
          onClick={() => missing.forEach((src) => bank.enqueue(src, size))}
        >
          <CopyPlus size={14} />
          Build missing
        </button>
      </div>
      <div className="pv-list">
        {videos.map((src) => {
          const file = bank.file(src),
            busy = info.busy === src.id,
            queued = bank.queued(src)
          const thumb = player.thumbs.get(src.id)?.[0]
          const issue = bank.issue(src)
          const budget = proxyBudget(src, size)
          const dimensions = file || budget
          const same = file && file.width === budget.width && file.height === budget.height
          return (
            <div key={src.id} className="pv-row">
              <div className="pv-still">
                {thumb ? <img src={thumb} alt="" /> : <Film size={19} />}
                <small>{timecode(src.duration, desk.d.fps, false)}</small>
              </div>
              <div className="pv-desc">
                <strong title={src.name}>{src.name}</strong>
                <div className="pv-dims">
                  <span>
                    {src.width} × {src.height}
                  </span>
                  <ChevronRight size={12} />
                  <span>
                    {dimensions.width} × {dimensions.height}
                  </span>
                </div>
                <div className="pv-format">
                  {busy ? (
                    <>
                      <LoaderCircle size={11} />
                      Building {Math.round(100 * info.progress)}%
                    </>
                  ) : queued ? (
                    'Waiting'
                  ) : file ? (
                    <>
                      <Check size={11} />
                      {file.codec} · {sizeText(file.blob.size)} · {file.cached ? 'On device' : 'This tab'}
                    </>
                  ) : (
                    <>Estimated {sizeText(budget.bytes)}</>
                  )}
                </div>
              </div>
              <div className="pv-buttons">
                {busy || queued ? (
                  <button className="s-chip" onClick={() => bank.cancel(src)}>
                    <X size={13} />
                    Cancel
                  </button>
                ) : (
                  <>
                    <button
                      className="s-chip"
                      disabled={same}
                      aria-label={(file ? 'Rebuild ' : 'Build ') + src.name}
                      onClick={() => bank.enqueue(src, size)}
                    >
                      {file ? <RefreshCw size={13} /> : <FileVideo size={13} />}
                      {same ? 'Ready' : file ? 'Rebuild' : 'Build'}
                    </button>
                    {file && (
                      <IconButton
                        label={'Remove proxy for ' + src.name}
                        icon={Trash2}
                        run={() => bank.remove(src)}
                        size={14}
                      />
                    )}
                  </>
                )}
              </div>
              {busy && <progress aria-label={'Progress for ' + src.name} value={info.progress} max={1} />}
              {issue && <span role="alert">{issue}</span>}
            </div>
          )
        })}
        {!videos.length && (
          <div className="pv-empty">
            <Film size={31} />
            <strong>No video sources yet</strong>
            <Help>Import a movie to make a lightweight playback copy.</Help>
          </div>
        )}
      </div>
      <div className="pv-end">
        <HardDrive size={18} />
        <Help>
          Built in the background on this device.{' '}
          {home.hosted
            ? 'Hosted project proxies last until you close or reload the tab.'
            : 'Clear these copies here to free browser space.'}{' '}
          Only the originals go into exported movies and project files.
        </Help>
        {info.busy ? (
          <button className="s-chip" onClick={() => bank.cancel()}>
            Cancel all
          </button>
        ) : (
          <button
            className="s-chip"
            disabled={!info.count}
            onClick={() => videos.forEach((src) => bank.remove(src))}
          >
            Clear proxies
          </button>
        )}
      </div>
    </Modal>
  )
}
