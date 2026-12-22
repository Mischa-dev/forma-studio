import { useState } from 'react'
import { AppWindow, Download, Plug, RefreshCw, Search } from 'lucide-react'
import type { S } from '../ui'
import { Modal } from '../suite/widgets'
import { helper, unreachable, useHelper, type Listed } from './helper'
import { hosted } from './schema'
import { usePlugin } from './session'
import { pluginStatus } from './status'
import './plugins.css'

const download =
  'https://github.com/Mischa-dev/forma-studio/releases/download/forma-plugins/Forma-Plugins-Mac.zip'
const onMac = /mac/i.test(navigator.platform)

export default function PluginPanel({ s }: S) {
  const { status } = useHelper()
  const { fresh } = s.pluginFor
  const plugin = fresh ? undefined : hosted(s.track)
  return (
    <Modal
      title={plugin?.name ?? 'Plugins on this computer'}
      subtitle={fresh ? 'Add track  /  Plugin' : 'Instrument  /  ' + s.track.name}
      cls="plug-modal"
      width={500}
      close={() => s.show('')}
    >
      {plugin && <Current s={s} />}
      {status === 'ready' ? <Choose s={s} /> : <Connect />}
    </Modal>
  )
}

function Current({ s }: S) {
  const { status, reason } = usePlugin(s.track.id)
  const silent = status === 'away' || status === 'missing'
  return (
    <div className="plug-current">
      <p role="status">
        {pluginStatus(status)}
        {status === 'failed' && reason ? ' It said: ' + reason : ''}
      </p>
      {!silent && (
        <div>
          <button className="primary" onClick={() => void s.showPlugin(s.track)}>
            <AppWindow size={15} /> Open window
          </button>
          {!!s.track.clips.length && (
            <button
              className="secondary"
              onClick={() => {
                s.show('')
                void s.bounce(s.track)
              }}
            >
              Bounce to audio
            </button>
          )}
        </div>
      )}
      {!silent && !!s.track.clips.length && (
        <small>Sharing this song? Bounce first, so people without this plugin hear it too.</small>
      )}
    </div>
  )
}

function Connect() {
  const { status } = useHelper()
  const blocked = unreachable()
  if (blocked) return <p role="alert">{blocked}</p>
  if (status === 'asking')
    return (
      <div className="plug-steps">
        <p role="status">
          <b>Choose Allow in the Forma Plugins window.</b> It checks that you want this website,{' '}
          {location.host}, to play your plugins. It may be behind the browser.
        </p>
      </div>
    )
  return (
    <div className="plug-steps">
      <p>
        Play the VST and Audio Unit instruments you own inside Forma. A small free app called Forma Plugins
        runs them on your computer.
      </p>
      {status === 'refused' && (
        <p role="alert">
          Forma Plugins was told not to allow this website. To change that, quit it from the menu bar, open it
          again and connect.
        </p>
      )}
      {status === 'busy' && (
        <p role="alert">Forma Plugins is asking about another website. Answer it first, then connect.</p>
      )}
      {!onMac && <p>Forma Plugins is only ready for Mac so far.</p>}
      <ol hidden={!onMac}>
        <li>
          <a className="secondary" href={download}>
            <Download size={15} /> Download for Mac
          </a>
        </li>
        <li>
          Unzip it, move it to Applications and open it. The first time, macOS stops it. Go to{' '}
          <b>System Settings → Privacy &amp; Security</b> and choose <b>Open Anyway</b>. Already have it?{' '}
          <a href="forma-plugins://open">Open Forma Plugins</a>
        </li>
      </ol>
      <button className="primary" disabled={status === 'connecting'} onClick={() => helper.connect()}>
        <Plug size={15} /> {status === 'connecting' ? 'Connecting…' : 'Connect'}
      </button>
      {status === 'away' && (
        <p role="alert">
          Forma Plugins didn’t answer. Check that its plug icon is in the menu bar. If the browser asks to
          reach apps on this device, choose Allow.
        </p>
      )}
    </div>
  )
}

function Choose({ s }: S) {
  const { plugins, searching } = useHelper()
  const [text, find] = useState('')
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = plugins
    .filter((p) => words.every((w) => (p.name + ' ' + p.maker).toLowerCase().includes(w)))
    .sort((a, b) => a.name.localeCompare(b.name) || a.format.localeCompare(b.format))
  // The format only matters when the same instrument is installed twice.
  const twice = (p: Listed) => plugins.some((q) => q !== p && q.name === p.name && q.format !== p.format)
  const now = s.pluginFor.fresh ? undefined : hosted(s.track)?.id
  return (
    <div className="plug-choose">
      <div className="plug-find">
        <Search size={14} />
        <input
          type="search"
          name="name"
          aria-label="Search plugins"
          placeholder="Search plugins"
          value={text}
          onChange={(e) => find(e.target.value)}
        />
        <button
          title="Look for plugins again"
          aria-label="Look for plugins again"
          disabled={searching}
          onClick={() => helper.rescan()}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      <div className="plug-list" role="group" aria-label="Installed plugins">
        {shown.map((p) => (
          <button key={p.id} aria-pressed={p.id === now} onClick={() => p.id !== now && s.hostPlugin(p)}>
            <b>{p.name}</b>
            <span>{[p.maker, twice(p) && p.format].filter(Boolean).join(' · ')}</span>
          </button>
        ))}
      </div>
      <p role="status">
        {searching
          ? 'Looking for plugins…'
          : !plugins.length
            ? 'No instrument plugins were found on this computer.'
            : !shown.length
              ? 'No plugin matches that name.'
              : 'Instruments only for now. Effect plugins aren’t supported yet.'}
      </p>
    </div>
  )
}
