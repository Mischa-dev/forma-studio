import { calm, isWide, nearest, vivid } from './paper'
import { isMac } from '../keymap'
import {
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
  type ReactNode,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type CSSProperties, createContext, useContext } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronRight, X, RotateCcw, Search, Check, type LucideIcon } from 'lucide-react'
import { clamp, round } from './model'
import { onPinch, wasTap } from '../tap'
import { projectShortcut, useButtonPanel } from './useButtonPanel'

/** Recognize a project save without taking over ordinary editing shortcuts.
 * Num also appears in Music; its separate keyboard handler stays in charge there.
 */
export function saveField(e: KeyboardEvent) {
  if (e.defaultPrevented || !projectShortcut(e) || e.key.toLowerCase() !== 's') return
  const el = e.target
  if (
    (el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement) &&
    el.closest('.suite')
  )
    return el
}

export function InlineName({
  label,
  value,
  maxLength,
  set,
  close,
}: {
  label: string
  value: string
  maxLength: number
  set: (name: string) => void
  close: () => void
}) {
  function commit(input: HTMLInputElement) {
    const name = input.value.trim()
    if (name && name !== value) set(name)
  }
  return (
    <input
      aria-label={label}
      autoFocus
      required
      maxLength={maxLength}
      onFocus={(e) => e.target.select()}
      defaultValue={value}
      onBlur={(e) => {
        commit(e.currentTarget)
        close()
      }}
      onKeyDown={(e) => {
        if (saveField(e.nativeEvent)) commit(e.currentTarget)
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          e.currentTarget.value = value
          e.currentTarget.blur()
        }
      }}
    />
  )
}
export type Command = {
  id?: string
  name: string
  icon?: LucideIcon
  keys?: string
  run: () => void
  disabled?: boolean
  group?: string
  active?: boolean
  hint?: string
}
export const fileGroups = ['Project', 'Save', 'Share', 'Tools', 'Settings and help'] as const
/** Every workspace lists its File menu in the same groups and order. */
export const fileMenu = (groups: Record<(typeof fileGroups)[number], Command[]>): Command[] =>
  fileGroups.flatMap((group) => groups[group].map((c) => ({ ...c, group })))
export const cx = (...str: Array<string | undefined | false | null>) => str.filter(Boolean).join(' ')
export function IconButton({
  icon: Icon,
  label,
  active,
  run,
  disabled,
  size = 16,
  children,
  cls = '',
  onPointerDown,
  onPointerUp,
}: {
  icon?: LucideIcon
  label: string
  active?: boolean
  disabled?: boolean
  run?: () => void
  size?: number
  children?: ReactNode
  cls?: string
  onPointerDown?: (e: ReactPointerEvent<HTMLButtonElement>) => void
  onPointerUp?: (e: ReactPointerEvent<HTMLButtonElement>) => void
}) {
  return (
    <button
      type="button"
      className={cx('s-btn', active && 'is-active', cls)}
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={run}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {Icon && <Icon size={size} />}
      {children}
    </button>
  )
}
export function Help({ children }: { children: ReactNode }) {
  return <p className="s-help">{children}</p>
}
export function Group({
  title,
  children,
  trail,
  initial = true,
  always = false,
}: {
  title: string
  children: ReactNode
  trail?: ReactNode
  initial?: boolean
  always?: boolean
}) {
  const [open, set] = useState(initial)
  return (
    <section className="s-fold">
      <div className="s-fold-head">
        {always ? (
          <b>{title}</b>
        ) : (
          <button type="button" aria-expanded={open} onClick={() => set(!open)}>
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            {title}
          </button>
        )}
        {trail}
      </div>
      {(open || always) && <div className="s-fold-body">{children}</div>}
    </section>
  )
}
export function Tabs<T extends string>({
  value,
  options,
  set,
  label = 'Panel',
}: {
  value: T
  options: readonly T[]
  set: (v: T) => void
  label?: string
}) {
  return (
    <div className="s-tabs" aria-label={label} role="group">
      {options.map((v) => (
        <button key={v} aria-pressed={v === value} onClick={() => set(v)}>
          {v}
        </button>
      ))}
    </div>
  )
}
export function Select<T extends string>({
  label,
  value,
  values,
  set,
  format,
  hide = false,
}: {
  label: string
  value: T
  values: readonly T[]
  set: (v: T) => void
  format?: (v: T) => string
  hide?: boolean
}) {
  return (
    <label className="s-property">
      {!hide && <span>{label}</span>}
      <select aria-label={label} value={value} onChange={(e) => set(e.target.value as T)}>
        {values.map((v) => (
          <option key={v} value={v}>
            {format ? format(v) : v.replace(/-/g, ' ').replace(/^\w/, (t) => t.toUpperCase())}
          </option>
        ))}
      </select>
    </label>
  )
}
/** Whether the open project can use colors beyond sRGB. */
export const WideColors = createContext(false)
export function Color({
  label,
  value,
  set,
  compact = false,
}: {
  label: string
  value: string
  set: (v: string) => void
  compact?: boolean
}) {
  const [input, change] = useState<string>()
  const wide = useContext(WideColors) || isWide(value),
    on = isWide(value),
    shown = on ? calm(value) : value,
    give = (hex: string) => set(on ? vivid(hex) : hex)
  const validHex = /^#?[\da-f]{6}$/i
  const picker = (
    <input
      title={label}
      type="color"
      list="forma-mood-colors"
      value={shown}
      aria-label={label}
      onChange={(e) => give(e.target.value)}
    />
  )
  if (compact) return picker
  return (
    <div className="s-property">
      <span>{label}</span>
      <div className="s-color">
        {wide && (
          <button
            type="button"
            className="s-chip s-vivid"
            aria-pressed={on}
            aria-label={label + ' vivid'}
            title={
              on ? 'Beyond sRGB. Click for the nearest usual color.' : 'Use the most vivid version of this color'
            }
            disabled={!on && !isWide(vivid(value))}
            onClick={() => set(on ? nearest(value) : vivid(value))}
          >
            P3
          </button>
        )}
        {picker}
        <input
          className="s-hex"
          aria-invalid={input !== undefined && !validHex.test(input)}
          value={input ?? shown.toUpperCase()}
          maxLength={7}
          aria-label={label + ' hex'}
          onChange={(e) => {
            const v = e.target.value
            change(v)
            if (validHex.test(v)) give('#' + v.replace('#', ''))
          }}
          onBlur={() => change(undefined)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
      </div>
    </div>
  )
}

export function trackPointer(
  e: ReactPointerEvent,
  onMove: (ev: PointerEvent, dx: number, dy: number) => void,
  end?: (ev: PointerEvent, canceled?: boolean) => void,
) {
  if (wasTap(e)) return end?.(e.nativeEvent)
  e.preventDefault()
  const x = e.clientX,
    y = e.clientY,
    id = e.pointerId,
    target = e.currentTarget
  target.setPointerCapture(id)
  const move = (ev: PointerEvent) => {
    if (ev.pointerId === id) onMove(ev, ev.clientX - x, ev.clientY - y)
  }
  const done = (ev: PointerEvent) => {
    if (ev.pointerId === id) finish(ev)
  }
  const release = onPinch(e, () => finish(e.nativeEvent, true))
  const finish = (ev: PointerEvent, canceled?: boolean) => {
    release()
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', done)
    window.removeEventListener('pointercancel', done)
    target.removeEventListener('lostpointercapture', done as EventListener)
    end?.(ev, canceled)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', done)
  window.addEventListener('pointercancel', done)
  target.addEventListener('lostpointercapture', done as EventListener)
}
/** Track an opt-in gesture that may be canceled without committing an edit. */
export function dragPointer(
  e: ReactPointerEvent,
  onMove: (ev: PointerEvent, dx: number, dy: number) => void,
  onFinish: (ev?: PointerEvent) => void,
  preservePress = false,
) {
  if (!preservePress) e.preventDefault()
  const { pointerId, clientX, clientY, currentTarget: target } = e
  let done = false
  const finish = (ev?: PointerEvent) => {
    if (done) return
    done = true
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', lost)
    target.removeEventListener('lostpointercapture', lost as EventListener)
    window.removeEventListener('keydown', key, true)
    window.removeEventListener('blur', blur)
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId)
    onFinish(ev)
  }
  const cancel = () => finish()
  const move = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) onMove(ev, ev.clientX - clientX, ev.clientY - clientY)
  }
  const up = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) finish(ev)
  }
  const lost = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) cancel()
  }
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape') return
    ev.preventDefault()
    ev.stopImmediatePropagation()
    cancel()
  }
  const blur = () => cancel()
  target.setPointerCapture(pointerId)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', lost)
  target.addEventListener('lostpointercapture', lost as EventListener)
  window.addEventListener('keydown', key, true)
  window.addEventListener('blur', blur)
  return cancel
}

type NumericScrub = {
  initial: number
  preview: (n: number) => void
  finish: (n?: number) => void
}
type NumProps = {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  unit?: string
  set: (n: number) => void
  reset?: number
  compact?: boolean
  caption?: string
  scrub?: () => NumericScrub | undefined
}
export function Num({
  label,
  value,
  min = -1e6,
  max = 1e6,
  step = 1,
  unit = '',
  set,
  reset,
  compact,
  caption,
  scrub,
}: NumProps) {
  const [draft, write] = useState<string>()
  const cancelDrag = useRef<() => void>(undefined)
  useEffect(() => () => cancelDrag.current?.(), [])
  const invalid = draft !== undefined && (!draft.trim() || !Number.isFinite(+draft))
  const valid = (v: number) => clamp(round(v, 5), min, max)
  function commit() {
    if (draft !== undefined && !invalid) set(valid(+draft))
    write(undefined)
  }
  function begin(e: ReactPointerEvent, input = false) {
    if (e.button !== 0 || !e.isPrimary) return
    if (!scrub) {
      if (!input)
        trackPointer(e, (m, dx) =>
          set(valid(value + Math.round(dx * (m.shiftKey ? 0.1 : m.altKey ? 4 : 1)) * step)),
        )
      return
    }
    if (draft !== undefined || (input && e.pointerType === 'touch')) return
    cancelDrag.current?.()
    let gesture: NumericScrub | undefined
    let next = value
    cancelDrag.current = dragPointer(
      e,
      (m, dx, dy) => {
        if (!gesture && (Math.abs(dx) < 4 || Math.abs(dx) < Math.abs(dy))) return
        gesture ??= scrub()
        if (!gesture) return
        m.preventDefault()
        const delta = Math.round(dx * (m.shiftKey ? 0.1 : m.altKey ? 4 : 1)) * step
        next = delta ? valid(gesture.initial + delta) : gesture.initial
        gesture.preview(next)
      },
      (ev) => {
        cancelDrag.current = undefined
        gesture?.finish(ev && next !== gesture.initial ? next : undefined)
      },
      input,
    )
  }
  return (
    <div className={cx('s-num', compact && 'compact', scrub && 'scrubbable')}>
      <span
        title={label + ' · Drag to adjust'}
        onDoubleClick={() => reset !== undefined && set(reset)}
        onPointerDown={(e) => begin(e)}
      >
        {caption ?? label}
      </span>
      <input
        aria-label={label}
        type="text"
        inputMode="decimal"
        title={scrub ? label + ' · Drag to adjust or click to type' : undefined}
        onPointerDown={scrub ? (e) => begin(e, true) : undefined}
        aria-invalid={invalid}
        value={draft ?? String(round(value, step < 0.01 ? 4 : step < 1 ? 2 : 1))}
        onFocus={(e) => e.target.select()}
        onChange={(e) => write(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (saveField(e.nativeEvent)) commit()
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            write(undefined)
            e.stopPropagation()
            requestAnimationFrame(
              () => document.activeElement instanceof HTMLInputElement && document.activeElement.blur(),
            )
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            write(undefined)
            set(valid(value + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1)))
          }
        }}
      />
      {unit && <small>{unit}</small>}
    </div>
  )
}
export function Slider({ reset = 0, min = 0, max = 100, step = 1, ...p }: NumProps) {
  const v = clamp((p.value - min) / (max - min), 0, 1) * 100,
    base = clamp((reset - min) / (max - min), 0, 1) * 100
  return (
    <div
      className="s-slider"
      onDoubleClick={(e) => {
        if (!(e.target instanceof HTMLInputElement && e.target.type === 'text')) p.set(reset)
      }}
    >
      <Num {...p} min={min} max={max} step={step} reset={reset} />
      <input
        type="range"
        title={p.label + ' · Double-click to reset'}
        aria-label={p.label + ' slider'}
        value={p.value}
        min={min}
        max={max}
        step={step}
        style={{ '--from': Math.min(v, base) + '%', '--to': Math.max(v, base) + '%' } as CSSProperties}
        onChange={(e) => p.set(+e.target.value)}
      />
    </div>
  )
}
export function Reset({ run, label = 'Reset' }: { run: () => void; label?: string }) {
  return <IconButton label={label} icon={RotateCcw} run={run} size={13} />
}
export function Modal({
  title,
  children,
  close,
  width = 460,
  cls = '',
  subtitle,
}: {
  title: string
  children: ReactNode
  close: () => void
  width?: number
  cls?: string
  subtitle?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const main = dialog.querySelector<HTMLInputElement>('.s-modal-body input[name="name"],.s-find input')
    if (main) {
      main.focus()
      main.select()
    }
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={cx('s-modal', cls)}
      style={{ width }}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onPointerDown={(e) => {
        const b = e.currentTarget.getBoundingClientRect()
        if (
          e.target === e.currentTarget &&
          (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
        )
          close()
      }}
    >
      <div className="s-modal-head">
        <div>
          {subtitle && <small>{subtitle}</small>}
          <h2>{title}</h2>
        </div>
        <IconButton label="Close" icon={X} run={close} />
      </div>
      <div className="s-modal-body">{children}</div>
    </dialog>
  )
}
const modifiers: Record<string, number> = { '⌘': 0, Mod: 0, '⌥': 1, Alt: 1, '⇧': 2, Shift: 2 }
/** Write a shortcut the way this computer does: ⇧⌘S on a Mac, Ctrl+Shift+S elsewhere. */
export function showKeys(keys: string, mac = isMac) {
  if (keys.includes(' / ')) return keys
  const used = [false, false, false]
  let control = false
  const rest = keys.split(/ \+ |\s+|\+(?=.)/).filter((k) => {
    if (k === 'Ctrl' || k === '⌃') return !(control = true)
    if (!(k in modifiers)) return true
    return !(used[modifiers[k]] = true)
  })
  const [command, option, shift] = used
  if (!command && !option && !shift && !control) return keys
  const key = rest.join(' ')
  return mac
    ? (control ? '⌃' : '') + (option ? '⌥' : '') + (shift ? '⇧' : '') + (command ? '⌘' : '') + key
    : [(command || control) && 'Ctrl', option && 'Alt', shift && 'Shift', key].filter(Boolean).join('+')
}
export function commandList(commands: Command[], close: (event: ReactMouseEvent) => void, at = -1) {
  return commands.map(({ name, run, keys, icon: Icon, active, disabled, group, hint, id }, i) => (
    <div key={id || name}>
      {group && (!i || group !== commands[i - 1].group) && <small className="s-command-group">{group}</small>}
      <button
        aria-label={name}
        className={cx('s-command', at === i && 'focus')}
        type="button"
        disabled={disabled}
        onClick={(e) => {
          close(e)
          run()
        }}
      >
        {Icon ? <Icon size={16} /> : active ? <Check size={16} /> : <span className="s-placeholder" />}
        <span>
          {name}
          {hint && <small>{hint}</small>}
        </span>
        {keys && <kbd>{showKeys(keys)}</kbd>}
      </button>
    </div>
  ))
}
export function Popup({
  children,
  label,
  commands,
  align = 'left',
  resumePlaybackKeys = false,
  className = 's-btn',
  title,
  foot,
}: {
  children: ReactNode
  label: string
  commands: Command[]
  // Only the player returns pointer choices to the transport. Everywhere
  // else, including nested editors, keep navigation in the same toolbar.
  resumePlaybackKeys?: boolean
  align?: 'left' | 'right'
  className?: string
  title?: string
  foot?: ReactNode
}) {
  const { open, close, button, panel, triggerProps, panelProps } = useButtonPanel(label)
  useLayoutEffect(() => {
    if (!open) return
    const p = panel.current!,
      b = button.current!
    function position() {
      const r = b.getBoundingClientRect()
      p.style.left =
        clamp(
          align === 'right' ? r.right - p.offsetWidth : r.left,
          6,
          Math.max(6, innerWidth - p.offsetWidth - 6),
        ) + 'px'
      p.style.top = clamp(r.bottom + 5, 6, Math.max(6, innerHeight - p.offsetHeight - 6)) + 'px'
    }
    position()
    window.addEventListener('resize', position)
    return () => {
      window.removeEventListener('resize', position)
    }
  }, [open, align])
  return (
    <>
      <button
        className={cx(className, open && 'is-active')}
        type="button"
        title={title || label}
        {...triggerProps}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div {...panelProps} className="s-menu">
            {commandList(commands, (event) => close(!resumePlaybackKeys || event.detail === 0))}
            {foot}
          </div>,
          button.current?.closest('dialog') || button.current?.closest('.suite') || document.body,
        )}
    </>
  )
}
export function SearchCommands({ commands, close }: { commands: Command[]; close: () => void }) {
  const [query, search] = useState(''),
    [at, set] = useState(0)
  const match = commands.filter(
    (c) =>
      !c.disabled &&
      query
        .toLowerCase()
        .trim()
        .split(/\s+/)
        .every((q) => (c.name + ' ' + (c.group || '') + ' ' + (c.hint || '')).toLowerCase().includes(q)),
  )
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector('.focus')?.scrollIntoView({ block: 'nearest' })
  }, [at])
  return (
    <Modal close={close} title="Find a command" width={540}>
      <div className="s-find">
        <Search size={17} />
        <input
          autoFocus
          placeholder="Search tools and shortcuts"
          aria-label="Find a command"
          value={query}
          onChange={(e) => {
            search(e.target.value)
            set(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && match[at]) {
              e.preventDefault()
              close()
              match[at].run()
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              set((at + (e.key === 'ArrowDown' ? 1 : -1) + match.length) % Math.max(1, match.length))
            }
          }}
        />
        <kbd>ESC</kbd>
      </div>
      <div ref={ref} className="s-results">
        {commandList(match, () => close(), at)}
        {!match.length && <Help>No matching commands.</Help>}
      </div>
    </Modal>
  )
}
const pressed = ['checkbox', 'radio', 'range', 'color']
export function isTyping(e: KeyboardEvent) {
  const t = e.target
  // Undo and other Ctrl shortcuts still work right after using a checkbox or slider.
  const control = t instanceof HTMLInputElement && pressed.includes(t.type) && (e.ctrlKey || e.metaKey)
  return (
    e.defaultPrevented ||
    document.querySelector('dialog[open]') ||
    (!projectShortcut(e) && document.querySelector('.s-menu')) ||
    (t instanceof HTMLElement &&
      !control &&
      (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)))
  )
}
export function commandKey(e: KeyboardEvent) {
  return (
    (e.ctrlKey || e.metaKey ? 'mod+' : '') +
    (e.altKey ? 'alt+' : '') +
    (e.shiftKey ? 'shift+' : '') +
    e.key.toLowerCase()
  )
}
export function useHotkeys(fn: (key: string, e: KeyboardEvent) => boolean | void, active = true) {
  const latest = useRef(fn)
  latest.current = fn
  useEffect(() => {
    if (!active) return
    function onKey(e: KeyboardEvent) {
      if (isTyping(e)) return
      if (
        (e.key === ' ' || e.key === 'Enter') &&
        e.target instanceof HTMLButtonElement &&
        e.target.matches(':focus-visible')
      )
        return
      if (latest.current(commandKey(e), e)) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}
