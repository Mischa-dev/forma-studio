import { download } from './suite/media'
import { useEffect, useState, useRef } from 'react'
import { RotateCcw, Keyboard, SlidersHorizontal, Search, X } from 'lucide-react'
import {
  profile,
  layouts,
  commands,
  chord,
  bindKey,
  keyIndex,
  assigned,
  displayKey,
  noteKeys,
  drumLayouts,
  drumLayoutNames,
  type DrumKeys,
  reserved,
  defaults,
  type Preferences,
} from './keymap'
import type { S } from './ui'
import type { Tool } from './studio'
import './preferences.css'

export function ToolChooser({ s }: S) {
  const items: [string, Tool][] = [
    ['T', 'Select'],
    ['P', 'Draw'],
    ['E', 'Erase'],
    ['I', 'Split'],
    ['M', 'Mute'],
    ['B', 'Paint'],
    ['Y', 'Play'],
    ['A', 'Automate'],
  ]
  const pick = (tool: Tool) => {
    s.setTool(tool)
    s.show('')
  }
  return (
    <div
      className="pref-tools"
      onKeyDown={(e) => {
        const tool = items.find(([key]) => key === e.key.toUpperCase())
        if (tool) {
          e.preventDefault()
          pick(tool[1])
        }
      }}
    >
      {items.map(([key, tool], i) => (
        <button type="button" autoFocus={i === 0} key={tool} onClick={() => pick(tool)}>
          {tool}
          <kbd>{key}</kbd>
        </button>
      ))}
    </div>
  )
}
export default function PreferencesPanel({ s }: S) {
  const file = useRef<HTMLInputElement>(null)
  const [incoming, review] = useState<Preferences>(),
    [error, warn] = useState('')
  async function read(f?: File) {
    if (!f) return
    warn('')
    review(undefined)
    try {
      if (f.size > 100000) throw Error()
      const data = JSON.parse(await f.text())
      if (data.format !== 'forma-settings-1') throw Error()
      review(profile(data.settings))
    } catch {
      warn('Check the file format and shortcuts. Current settings were kept.')
    }
  }
  const p = s.prefs
  const [tab, open] = useState('Key commands')
  const [query, search] = useState(''),
    [group, filter] = useState('All')
  const [record, listen] = useState(''),
    [pending, confirm] = useState('')
  const [reset, ask] = useState(false)
  function update(data: Partial<Preferences>) {
    s.updatePrefs({ ...p, ...data })
  }
  function cancel() {
    listen('')
    confirm('')
    ask(false)
  }
  function apply(id: string, key: string) {
    s.updatePrefs(bindKey(p, id, key))
    cancel()
  }
  const conflict = keyIndex(p).get(pending)
  const name = (id?: string) => commands.find((x) => x.id === id)?.label
  useEffect(() => {
    if (!record) return
    function handler(e: KeyboardEvent) {
      e.preventDefault()
      e.stopPropagation()
      if (e.repeat) return
      if (e.key === 'Escape') {
        cancel()
        return
      }
      const key = chord(e)
      if (!key || e.key === 'Tab') return
      confirm(key)
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [record])
  const rows = commands.filter(
    (c) =>
      (group === 'All' || group === c.group) &&
      query
        .toLowerCase()
        .split(/\s+/)
        .every((q) =>
          [c.label, c.group, displayKey(assigned(p, c.id)), assigned(p, c.id)]
            .join(' ')
            .toLowerCase()
            .includes(q),
        ),
  )
  const blocked = (key: string) => p.typing && key.length === 1 && noteKeys.includes(key.toLowerCase())
  return (
    <div className="pref-body">
      <div className="pref-tabs">
        {['Key commands', 'Playback & editing'].map((t, i) => (
          <button
            type="button"
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              cancel()
              open(t)
            }}
          >
            {i ? <SlidersHorizontal size={15} /> : <Keyboard size={15} />} {t}
          </button>
        ))}
      </div>
      {tab === 'Key commands' ? (
        <>
          <div className="pref-layouts">
            {layouts.map((l) => (
              <button
                type="button"
                key={l}
                aria-pressed={p.layout === l}
                onClick={() => {
                  cancel()
                  update({
                    layout: l,
                    typing: l === 'Forma',
                    drumKeys: l === 'Logic Pro' ? 'logic' : 'right',
                  })
                }}
              >
                {l}
                <small>
                  {l === 'Forma' ? 'Studio default' : l === 'Logic Pro' ? 'US · Tracks' : 'Playlist'}
                </small>
              </button>
            ))}
          </div>
          <div className="pref-note">
            Presets use the closest available Music commands. Browser and focused editor shortcuts can take
            priority. Select any key to change it.
          </div>
          <label className="pref-toggle">
            <input
              type="checkbox"
              checked={p.typing}
              onChange={(e) => update({ typing: e.target.checked })}
            />
            Typing piano · A–K play notes
          </label>
          <label className="pref-toggle">
            Drum pads
            <select
              aria-label="Drum pad keys"
              value={p.drumKeys}
              onChange={(e) => update({ drumKeys: e.target.value as DrumKeys })}
            >
              {drumLayouts.map((k) => (
                <option key={k} value={k}>
                  {drumLayoutNames[k]}
                </option>
              ))}
            </select>
          </label>
          {record ? (
            <div className="pref-record" role="status">
              <strong>{name(record)}</strong>{' '}
              {pending ? <kbd>{displayKey(pending)}</kbd> : 'Press keys together · Esc cancels'}
              {pending && (
                <>
                  <span>
                    {conflict && conflict !== record ? 'Replaces “' + name(conflict) + '”. ' : ''}
                    {blocked(pending) ? 'Typing piano uses this key. ' : ''}
                    {reserved(pending) ? 'Some browsers reserve this shortcut. ' : ''}
                  </span>
                  <button type="button" onClick={() => apply(record, pending)}>
                    {conflict && conflict !== record ? 'Reassign' : 'Assign'}
                  </button>
                </>
              )}
              <button type="button" onClick={cancel}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="pref-search">
              <Search size={15} />
              <input
                type="search"
                aria-label="Search commands or shortcuts"
                placeholder="Find action or key…"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <select aria-label="Command category" value={group} onChange={(e) => filter(e.target.value)}>
                {['All', ...new Set(commands.map((c) => c.group))].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </div>
          )}
          <div className="pref-list">
            {rows.map((c) => {
              const k = assigned(p, c.id)
              return (
                <div key={c.id}>
                  <span>
                    {c.label}
                    <small>
                      {c.group}
                      {blocked(k) ? ' · Piano has priority' : reserved(k) ? ' · Browser may reserve' : ''}
                    </small>
                  </span>
                  <button
                    className="pref-key"
                    aria-label={'Change binding for ' + c.label}
                    type="button"
                    onClick={() => {
                      cancel()
                      listen(c.id)
                    }}
                  >
                    {displayKey(k) || 'Assign'}
                  </button>
                  <button
                    type="button"
                    title="Unbind"
                    aria-label={'Clear binding for ' + c.label}
                    disabled={!k}
                    onClick={() => apply(c.id, '')}
                  >
                    <X size={13} />
                  </button>
                </div>
              )
            })}
            {!rows.length && <p>No matching commands.</p>}
          </div>
          <div className="pref-foot">
            <small>{rows.length} commands · Saved on this device</small>
            <button
              type="button"
              onClick={() => {
                if (!reset) {
                  ask(true)
                  return
                }
                update({
                  custom: { ...p.custom, [p.layout]: {} },
                  typing: p.layout === 'Forma',
                })
                cancel()
              }}
            >
              <RotateCcw size={13} />
              {reset ? 'Confirm reset' : 'Reset layout'}
            </button>
          </div>
        </>
      ) : (
        <div className="pref-options">
          <div className="pref-transfer">
            <input
              hidden
              type="file"
              ref={file}
              accept=".json"
              aria-label="Import Forma settings"
              onChange={(e) => {
                void read(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() =>
                download(
                  new Blob([JSON.stringify({ format: 'forma-settings-1', settings: p }, null, 2)], {
                    type: 'application/json',
                  }),
                  'Forma-settings.json',
                )
              }
            >
              Export settings
            </button>
            <button type="button" onClick={() => file.current?.click()}>
              Import settings
            </button>
          </div>
          {incoming && (
            <div className="pref-record">
              Replace all layouts and playback defaults with this {incoming.layout} profile?
              <button
                type="button"
                onClick={() => {
                  s.updatePrefs(incoming)
                  review(undefined)
                }}
              >
                Apply profile
              </button>
              <button type="button" onClick={() => review(undefined)}>
                Cancel
              </button>
            </div>
          )}
          {error && <div role="alert">{error}</div>}
          <b>When Music opens</b>
          {(
            [
              ['metro', 'Metronome'],
              ['cycle', 'Cycle playback'],
            ] as const
          ).map(([k, label]) => (
            <label className="pref-toggle" key={k}>
              <input type="checkbox" checked={p[k]} onChange={(e) => update({ [k]: e.target.checked })} />
              {label}
            </label>
          ))}
          {(
            [
              ['count', 'Count-in', [0, 1, 2]],
              ['snap', 'Snap grid', [4, 2, 1, 0.5, 0.25, 0.125, 0.01]],
              ['zoom', 'Timeline zoom', [1, 1.5, 2, 3, 4, 6]],
              ['octave', 'Typing octave', [1, 2, 3, 4, 5, 6]],
              ['velocity', 'Typing velocity', [0.35, 0.5, 0.65, 0.82, 1]],
              ['checkpoint', 'Local project checkpoints', [0, 5, 10, 15, 30, 60]],
            ] as const
          ).map(([k, label, values]) => (
            <label key={k}>
              {label}
              <select value={p[k]} onChange={(e) => update({ [k]: +e.target.value })}>
                {values.map((v) => (
                  <option value={v} key={v}>
                    {!v
                      ? 'Off'
                      : k === 'snap'
                        ? v === 0.01
                          ? 'Off'
                          : '1/' + 4 / v
                        : k === 'count'
                          ? v + ' bar' + (v === 1 ? '' : 's')
                          : k === 'velocity'
                            ? Math.round(v * 100) + '%'
                            : k === 'checkpoint'
                              ? v + ' min'
                              : k === 'zoom'
                                ? v + '×'
                                : v}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <div className="pref-note">
            Changes take effect now and on your next visit. Keep the five most recent automatic checkpoints
            per local song, photo, video or board. Named versions stay separate. Hosted projects use their own
            save system.
          </div>
          <button
            type="button"
            onClick={() =>
              update({
                ...defaults,
                typing: p.typing,
                drumKeys: p.drumKeys,
                layout: p.layout,
                custom: p.custom,
              })
            }
          >
            Restore playback defaults
          </button>
        </div>
      )}
    </div>
  )
}
