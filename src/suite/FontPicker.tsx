import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Lock, Monitor, Plus, Search, Trash2, TriangleAlert } from 'lucide-react'
import { clamp, errorText, fonts, type Doc } from './model'
import {
  canListLocal,
  fontAccept,
  fontLabel,
  fontMessage,
  fontsReady,
  hasFont,
  installFonts,
  listLocal,
  localFamilies,
  missingFonts,
  removeFont,
  takeLocal,
  useAddedFonts,
  useFontVersion,
} from './fonts'
import type { WorkProps } from './workbench'
import './fontPicker.css'

type Row = { family: string; group: string; removable?: boolean; note?: string; local?: boolean }
const bundled = 5
const css = (family: string) => '"' + family + '", "Inter Variable", sans-serif'

export function FontPicker({
  label,
  value,
  set,
  none,
}: {
  label: string
  value?: string
  set: (family: string | undefined) => void
  /** A first choice that leaves the font to something else. */
  none?: string
}) {
  const [open, show] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  useAddedFonts()
  const lost = !!value && !hasFont(value)
  return (
    <div className="s-property s-font">
      <span>{label}</span>
      <button
        ref={button}
        type="button"
        className="s-font-value"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-value={value ?? ''}
        title={lost ? value + ' isn’t on this device' : value && fontLabel(value)}
        onClick={() => show(!open)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          show(true)
        }}
      >
        {lost && <TriangleAlert size={12} aria-label="Missing font" />}
        <span style={value ? { fontFamily: css(value) } : undefined}>{value ? fontLabel(value) : none}</span>
        <ChevronDown size={12} />
      </button>
      {open && (
        <FontList
          label={label}
          value={value}
          none={none}
          anchor={button}
          close={(focus) => {
            show(false)
            if (focus) button.current?.focus({ preventScroll: true })
          }}
          set={set}
        />
      )}
    </div>
  )
}
function FontList({
  label,
  value,
  none,
  anchor,
  close,
  set,
}: {
  label: string
  value?: string
  none?: string
  anchor: React.RefObject<HTMLButtonElement | null>
  close: (focus: boolean) => void
  set: (family: string | undefined) => void
}) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const files = useRef<HTMLInputElement>(null)
  const added = useAddedFonts()
  const [query, search] = useState('')
  const [message, tell] = useState('')
  const [busy, wait] = useState('')
  const [removing, confirm] = useState('')
  const version = useFontVersion()
  const rows = useMemo(() => {
    const all: Row[] = [
      ...added.map((f) => ({
        family: f.family,
        group: f.mine ? 'Your fonts' : 'From projects',
        removable: f.mine,
        note: f.restricted ? 'Its license keeps it on this device' : undefined,
      })),
      ...fonts.map((family, n) => ({ family, group: n < bundled ? 'Forma fonts' : 'Common fonts' })),
    ]
    const names = new Set(all.map((r) => fontLabel(r.family).toLowerCase()))
    for (const family of localFamilies())
      if (!names.has(family.toLowerCase())) all.push({ family, group: 'On this computer', local: true })
    const order = ['Your fonts', 'From projects', 'Forma fonts', 'Common fonts', 'On this computer']
    const words = query.toLowerCase().trim().split(/\s+/)
    return all
      .filter((r) => words.every((w) => fontLabel(r.family).toLowerCase().includes(w)))
      .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
  }, [version, added.length, query])
  const choices = none && !query ? [undefined, ...rows] : rows
  const [at, move] = useState(() =>
    Math.max(
      0,
      choices.findIndex((r) => r?.family === value),
    ),
  )
  const active = Math.min(at, choices.length - 1)

  useLayoutEffect(() => {
    const p = panel.current!
    function position() {
      const r = anchor.current?.getBoundingClientRect()
      if (!r) return
      p.style.left = clamp(r.right - p.offsetWidth, 6, Math.max(6, innerWidth - p.offsetWidth - 6)) + 'px'
      p.style.top = clamp(r.bottom + 5, 6, Math.max(6, innerHeight - p.offsetHeight - 6)) + 'px'
    }
    position()
    const watch = new ResizeObserver(position)
    watch.observe(p)
    const outside = (e: Event) => {
      const t = e.target as Node
      if (!p.contains(t) && !anchor.current?.contains(t)) close(false)
    }
    window.addEventListener('resize', position)
    document.addEventListener('pointerdown', outside, true)
    return () => {
      watch.disconnect()
      window.removeEventListener('resize', position)
      document.removeEventListener('pointerdown', outside, true)
    }
  }, [])
  // Bring the computer's fonts into view once they join the end of the list.
  const jump = useRef(false)
  useLayoutEffect(() => {
    const first = choices.findIndex((r) => r?.local)
    if (!jump.current || first < 0) return
    jump.current = false
    move(first)
  })
  useLayoutEffect(() => {
    list.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' })
  }, [active, query])

  async function work(name: string, run: () => Promise<void>) {
    if (busy) return
    wait(name)
    tell('')
    try {
      await run()
    } catch (e) {
      // Closing the browser's own permission prompt is an answer, not a failure.
      if (!(e instanceof DOMException && e.name === 'AbortError')) tell(errorText(e))
    } finally {
      wait('')
    }
  }
  function choose(row?: Row) {
    if (!row?.local) {
      set(row?.family)
      close(true)
      return
    }
    void work('Adding ' + row.family + '…', async () => {
      set(await takeLocal(row.family))
      close(true)
    })
  }
  const add = (chosen: File[]) =>
    work('Adding fonts…', async () => {
      const result = await installFonts(chosen)
      if (result.families.length === 1 && !result.failed.length) {
        set(result.families[0])
        close(true)
        return
      }
      search('')
      move(none ? 1 : 0)
      tell(fontMessage(result))
    })
  function keys(e: ReactKeyboardEvent) {
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      close(true)
    }
    if (e.target !== panel.current?.querySelector('input')) return
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key]
    if (step) {
      e.preventDefault()
      move(clamp(active + step, 0, choices.length - 1))
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (choices.length) choose(choices[active])
    }
  }
  return createPortal(
    <div
      ref={panel}
      className="s-menu s-font-menu"
      role="group"
      aria-label={label + ' choices'}
      onKeyDown={keys}
      onDragOver={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void add([...e.dataTransfer.files])
      }}
    >
      <div className="s-font-search">
        <Search size={14} />
        <input
          autoFocus
          role="combobox"
          aria-label="Search fonts"
          aria-expanded
          aria-controls={id}
          aria-activedescendant={choices.length ? id + '-' + active : undefined}
          placeholder="Search fonts"
          value={query}
          onChange={(e) => {
            search(e.target.value)
            move(0)
          }}
        />
      </div>
      <div ref={list} id={id} role="listbox" aria-label={label} className="s-font-list">
        {choices.map((row, n) => {
          const family = row?.family
          const picked = family === value
          return (
            <div key={(row?.group ?? '') + family} role="presentation">
              {row && row.group !== choices[n - 1]?.group && (
                <small className="s-command-group">{row.group}</small>
              )}
              <div className="s-font-row" data-active={n === active || undefined} role="presentation">
                <button
                  type="button"
                  role="option"
                  id={id + '-' + n}
                  tabIndex={-1}
                  aria-selected={picked}
                  aria-label={family ? fontLabel(family) : none}
                  disabled={!!busy}
                  title={[family && fontLabel(family), row?.note].filter(Boolean).join(' · ')}
                  onClick={() => choose(row)}
                >
                  <span style={family ? { fontFamily: css(family) } : undefined}>
                    {family ? fontLabel(family) : none}
                  </span>
                  {row?.note && <Lock size={11} />}
                  {picked && <Check size={14} />}
                </button>
                {row?.removable && (
                  <button
                    type="button"
                    className="s-font-remove"
                    aria-label={(removing === family ? 'Confirm removing ' : 'Remove ') + family}
                    title="Remove from your fonts"
                    onBlur={() => confirm('')}
                    onClick={() => {
                      if (removing !== family) return confirm(family!)
                      void work('Removing…', () => removeFont(family!))
                    }}
                  >
                    {removing === family ? 'Remove?' : <Trash2 size={13} />}
                  </button>
                )}
              </div>
            </div>
          )
        })}
        {!choices.length && <p className="s-help">No font with that name.</p>}
      </div>
      {(busy || message) && (
        <p className="s-font-message" role="status">
          {busy || message}
        </p>
      )}
      <div className="s-font-actions">
        <button type="button" disabled={!!busy} onClick={() => files.current?.click()}>
          <Plus size={14} /> Add font files…
        </button>
        {canListLocal() && !localFamilies().length && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() =>
              void work('Waiting for permission…', async () => {
                await listLocal()
                search('')
                jump.current = true
              })
            }
          >
            <Monitor size={14} /> Show fonts on this computer
          </button>
        )}
      </div>
      <input
        ref={files}
        hidden
        multiple
        type="file"
        aria-label="Font files"
        accept={fontAccept}
        onChange={(e) => {
          const chosen = [...(e.target.files || [])]
          e.target.value = ''
          if (chosen.length) void add(chosen)
        }}
      />
    </div>,
    anchor.current?.closest('dialog') || anchor.current?.closest('.suite') || document.body,
  )
}

/** Says which fonts a project asks for that this device doesn't have. */
export function MissingFonts({ w }: WorkProps) {
  const version = useFontVersion()
  const [checked, check] = useState<Doc['fonts'] | null>(null)
  const [hidden, hide] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const { fonts: carried } = w.d
  useEffect(() => {
    let live = true
    // Fonts inside the project load first, so they are never reported missing.
    void fontsReady()
      .then(() => w.media.loadFonts(w.d))
      .catch(() => {})
      .then(() => live && check(carried))
    return () => {
      live = false
    }
  }, [carried])
  useEffect(() => {
    if (checked !== null) w.s.carryFonts()
  }, [version, checked])
  const lost = useMemo(() => (checked === null ? [] : missingFonts(w.d)), [w.d, version, checked])
  const names = lost.join(', ')
  if (!lost.length || hidden === names) return null
  return (
    <div className="s-font-missing" role="status">
      <TriangleAlert size={15} />
      <span>
        {lost.length === 1 ? names + ' isn’t' : names + ' aren’t'} on this device. That text shows in Inter
        until you add {lost.length === 1 ? 'it' : 'them'}.
      </span>
      <button type="button" onClick={() => input.current?.click()}>
        Add font files…
      </button>
      <button type="button" onClick={() => hide(names)}>
        Keep Inter for now
      </button>
      <input
        ref={input}
        hidden
        multiple
        type="file"
        aria-label="Missing font files"
        accept={fontAccept}
        onChange={(e) => {
          const chosen = [...(e.target.files || [])]
          e.target.value = ''
          if (chosen.length) void w.addFonts(chosen)
        }}
      />
    </div>
  )
}
