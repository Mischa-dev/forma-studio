import { useState, useEffect, useRef } from 'react'
import { Trash2, Repeat2, Copy, GripHorizontal, ChevronLeft, ChevronRight, FileAudio2 } from 'lucide-react'
import { type Clip, type Scene, type Slot, uid, type Track, clamp } from './model'
import { type S, css } from './ui'
import { sceneList, liveAt, fromMix, withSlot, maxScenes, colors, ordered } from './scenes'
import { meter } from './conductor'
import { importAudio } from './media'
import { makePattern } from './music'
import { Modal, Num, Select, Help, IconButton } from './suite/widgets'
import { errorText } from './suite/model'
import { LOCAL_LIMIT, validateProject } from './validate'
import './suite/workspace.css'
import './sceneTools.css'

export default function SetEditor({
  s,
  scene: base,
  create,
  close,
  t: focus,
}: S & { scene: Scene; create?: boolean; close: () => void; t?: Track }) {
  const p = s.project,
    list = sceneList(p),
    at = list.findIndex((sc) => sc.id === base.id)
  const [sc, draft] = useState(base),
    [move, shift] = useState(0)
  const [pending, stage] = useState<Map<string, Clip>>(new Map())
  const [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const [sure, ask] = useState<'remove' | 'reset'>()
  const target = useRef<HTMLSelectElement>(null),
    grid = meter(p)
  const index = create ? list.length : clamp(at + move, 0, list.length - 1)
  const slots = new Map(sc.slots.map((c) => [c.id, c]))
  const change = (v: Partial<Scene>) => {
    draft({ ...sc, ...v })
    warn('')
    ask(undefined)
  }
  const link = (slot: Slot) => change({ slots: withSlot(sc, slot).slots })
  useEffect(() => {
    if (focus) {
      target.current?.focus()
      target.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [focus])
  async function add(t: Track, key: 'empty' | 'generate' | File) {
    wait(true)
    try {
      const start = grid.ceil(Math.max(0, ...t.clips.map((c) => c.start + c.duration)))
      const c =
        key === 'empty'
          ? {
              name: t.name,
              id: uid(),
              start,
              duration: grid.start(grid.bar(start) + sc.bars) - start,
              notes: [],
            }
          : key === 'generate'
            ? makePattern(t, p, start, sc.bars)
            : await importAudio(key, key.name, p, start)
      if (c.start + c.duration > 32768) throw Error('No space for more regions on ' + t.name + '.')
      stage((prev) => new Map(prev).set(t.id, c))
      draft((prev) => withSlot(prev, { id: t.id, clip: c.id }))
      warn('')
    } catch (err) {
      warn(errorText(err))
    } finally {
      wait(false)
    }
  }
  const dispose = (op: 'remove' | 'reset') => {
    if (sure !== op) {
      ask(op)
      return
    }
    const scenes =
      op === 'reset'
        ? undefined
        : list
            .filter((row) => row.id !== sc.id)
            .map((row) => (row.target === sc.id ? { ...row, follow: undefined, target: undefined } : row))
    s.patch({ scenes })
    close()
  }
  function save(copy = false) {
    try {
      if (!sc.name.trim()) throw Error('Name the scene first.')
      if (at < 0 && !create) throw Error('That scene is gone. Close this window and choose another.')
      const tracks = p.tracks.map((t) => {
        const c = pending.get(t.id)
        if (!c || slots.get(t.id)?.clip !== c.id) return t
        if (t.clips.some((existing) => existing.start + existing.duration > c.start + 0.00001))
          throw Error('A new region has been added to ' + t.name + '. Choose another slot.')
        return { ...t, clips: [...t.clips, c] }
      })
      // Keep changes made by a collaborator on other cells while this dialog was open.
      const before = new Map(base.slots.map((c) => [c.id, c])),
        now = new Map(list[at]?.slots.map((c) => [c.id, c]))
      const rows = tracks.flatMap((t) => {
        const row = slots.get(t.id)
        const desired = !create && !copy && row === before.get(t.id) ? now.get(t.id) : row
        return desired && (desired.mode === 'hold' || t.clips.some((c) => c.id === desired.clip))
          ? [desired]
          : []
      })
      const entry = { ...sc, slots: rows, name: sc.name.trim() }
      if (!create && !copy && list[at]) {
        const preserve = <K extends keyof Scene>(k: K) => {
          if (sc[k] === base[k]) entry[k] = list[at][k]
        }
        preserve('name')
        preserve('color')
        preserve('follow')
        preserve('target')
        preserve('bars')
      }
      const scenes = list.slice()
      if (copy) {
        entry.id = uid()
        entry.name = entry.name.slice(0, 60) + ' copy'
      } else if (!create) scenes.splice(at, 1)
      scenes.splice(index + (copy ? 1 : 0), 0, entry)
      const next = { ...p, scenes, ...(pending.size ? { tracks } : {}) }
      if (pending.size) validateProject(next, LOCAL_LIMIT, p)
      s.edit(next)
      close()
      requestAnimationFrame(() =>
        document
          .querySelector('[data-column="' + entry.id + '"]')
          ?.scrollIntoView({ block: 'nearest', inline: 'center' }),
      )
    } catch (err) {
      warn(errorText(err))
    }
  }
  return (
    <Modal
      title={create ? 'New scene' : 'Edit scene'}
      subtitle="FORMA / LIVE GRID"
      width={624}
      close={close}
      cls="set-modal"
    >
      <div className="set-config">
        <div className="set-name s-strip">
          <input
            name="name"
            aria-label="Scene name"
            value={sc.name}
            maxLength={128}
            onChange={(e) => change({ name: e.target.value })}
          />
          {!create && (
            <div className="s-strip">
              <IconButton
                label="Move scene left"
                icon={ChevronLeft}
                disabled={index === 0}
                run={() => shift(index - 1 - at)}
              />
              <b>{String(index + 1).padStart(2, '0')}</b>
              <IconButton
                label="Move scene right"
                icon={ChevronRight}
                disabled={index >= list.length - 1}
                run={() => shift(index + 1 - at)}
              />
            </div>
          )}
        </div>
        <div className="set-color s-strip">
          {colors.map((c, i) => (
            <button
              key={c}
              type="button"
              style={{ backgroundColor: c }}
              aria-label={'Color ' + (i + 1)}
              aria-pressed={sc.color === c}
              onClick={() => change({ color: c })}
            />
          ))}
        </div>
        <div className="set-follow">
          <Select
            label="After"
            value={sc.follow || 'off'}
            values={['off', 'next', 'first', 'jump', 'stop'] as const}
            format={(q) =>
              ({
                off: 'Keep playing',
                next: 'Next scene',
                first: 'First scene',
                jump: 'Jump to…',
                stop: 'Stop all',
              })[q]
            }
            set={(follow) =>
              change({
                follow: follow === 'off' ? undefined : follow,
                target: follow === 'jump' ? list[0].id : undefined,
              })
            }
          />
          <Num label="Bars" min={1} max={64} value={sc.bars} set={(n) => change({ bars: Math.round(n) })} />
        </div>
        {sc.follow === 'jump' && (
          <Select
            label="Destination"
            value={sc.target || list[0].id}
            values={list.map((q) => q.id)}
            format={(id) => list.find((q) => q.id === id)?.name || 'Missing'}
            set={(target) => change({ target })}
          />
        )}
      </div>
      <div className="set-section s-strip">
        <strong className="grow">Cells</strong>
        <button onClick={() => change({ slots: fromMix(liveAt(p, s.setList, s.beat(), true)) })}>
          <GripHorizontal size={14} />
          Use current mix
        </button>
        <button onClick={() => change({ slots: [] })}>Clear all</button>
      </div>
      <div className="set-cells">
        {p.tracks.map((t) => {
          const row = slots.get(t.id),
            c = pending.get(t.id)
          const options = ordered(t).concat(c ? [c] : [])
          const valid = !!row?.clip && options.some((c) => c.id === row.clip)
          return (
            <div
              className={'set-cell' + (focus?.id === t.id ? ' focus' : '')}
              key={t.id}
              style={css({ '--tone': t.color })}
            >
              <b>{t.name}</b>
              <select
                ref={focus?.id === t.id ? target : undefined}
                aria-label={'Region for ' + t.name}
                disabled={busy}
                value={row?.mode === 'hold' ? '@hold' : valid ? row!.clip : ''}
                onChange={(e) => {
                  const id = e.target.value
                  if (id === '@generate' || id === '@empty')
                    void add(t, id === '@generate' ? 'generate' : 'empty')
                  else link(id === '@hold' ? { id: t.id, mode: 'hold' } : { id: t.id, clip: id || undefined })
                }}
              >
                <option value="">Stop</option>
                <option value="@hold">Keep playing</option>
                {options.map((clip) => (
                  <option key={clip.id} value={clip.id}>
                    {clip.name}
                    {clip === c ? ' · New' : ' · ' + grid.position(clip.start)}
                  </option>
                ))}
                {t.instrument !== 'audio' && (
                  <>
                    <option value="@generate">+ Generate pattern</option>
                    <option value="@empty">+ Empty MIDI</option>
                  </>
                )}
              </select>
              <button
                type="button"
                title={row?.mode === 'once' ? 'Play once' : 'Loop region'}
                aria-label={'Play ' + t.name + ' once'}
                aria-pressed={row?.mode === 'once'}
                disabled={!valid}
                className="set-once"
                onClick={() =>
                  link({ id: t.id, clip: row?.clip, mode: row?.mode === 'once' ? undefined : 'once' })
                }
              >
                {row?.mode === 'once' ? '1×' : <Repeat2 size={15} />}
              </button>
              {t.instrument === 'audio' ? (
                <label className="set-audio" title="Import a recording">
                  <FileAudio2 size={15} />
                  <input
                    aria-label={'Add audio to ' + t.name}
                    type="file"
                    accept="audio/*"
                    disabled={busy}
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) void add(t, file)
                      e.target.value = ''
                    }}
                  />
                </label>
              ) : (
                <i />
              )}
            </div>
          )
        })}
      </div>
      <Help>
        Stop silences a track when the scene starts. Keep playing carries its previous part over. Tap the
        repeat icon for a one-shot. New regions also appear in Tracks.
      </Help>
      {sure && (
        <Help>
          {sure === 'remove'
            ? 'Remove this scene? Its regions stay in the arrangement.'
            : 'Replace all saved scenes with automatic columns? This keeps every region.'}
        </Help>
      )}
      {error && <span role="alert">{error}</span>}
      <div className="set-actions">
        {!create && (
          <>
            <IconButton
              icon={Trash2}
              label="Remove scene"
              size={15}
              disabled={list.length === 1}
              run={() => dispose('remove')}
            >
              {sure === 'remove' ? 'Confirm' : ''}
            </IconButton>
            {p.scenes && (
              <button onClick={() => dispose('reset')}>
                {sure === 'reset' ? 'Confirm reset' : 'Auto grid'}
              </button>
            )}
            <div className="grow" />
            <button
              className="s-secondary"
              disabled={busy || list.length >= maxScenes}
              onClick={() => save(true)}
            >
              <Copy size={14} /> Duplicate
            </button>
          </>
        )}
        <button className="s-action" disabled={busy} onClick={() => save()}>
          {busy ? 'Loading…' : 'Save scene'}
        </button>
      </div>
    </Modal>
  )
}
