import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { PanelLeft, PanelRight, RotateCcw, Palette } from 'lucide-react'
import { localKey } from '../home'
import type { Kind } from './model'
import type { Command } from './widgets'
import './dock.css'

type Layout = { left: boolean; width?: number; studio: boolean }
const defaults: Layout = { left: false, studio: false }
function read(key: string): Layout {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}')
    return {
      left: value.left === true,
      studio: value.studio === true,
      width: Number.isFinite(value.width) ? Math.round(value.width) : undefined,
    }
  } catch {
    return defaults
  }
}

export function useDock(kind: Kind, open: () => void) {
  const key = 'forma:dock:v1:' + localKey() + ':' + kind
  const [layout, set] = useState(() => read(key))
  const [viewport, size] = useState(() => window.innerWidth)
  useEffect(() => {
    const update = () => size(window.innerWidth)
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  const video = kind === 'video'
  const min = video ? (viewport < 1100 ? 267 : 292) : 276
  const max = Math.max(min, Math.min(480, Math.floor(viewport * (video ? 0.36 : 0.42))))
  const fit = (value: number) => Math.min(max, Math.max(min, Math.round(value)))
  const width = fit(
    layout.width ??
      (video ? (viewport < 1100 ? 267 : Math.min(342, viewport * 0.22)) : Math.min(326, viewport * 0.212)),
  )
  // Resize with one visual update per frame. Persist only the settled value.
  const pending = useRef(0),
    next = useRef(layout)
  function commit() {
    if (pending.current) cancelAnimationFrame(pending.current)
    pending.current = 0
    set(next.current)
    try {
      localStorage.setItem(key, JSON.stringify(next.current))
    } catch {}
  }
  function change(patch: Partial<Layout>, live = false) {
    next.current = { ...next.current, ...patch }
    if (!live) return commit()
    if (!pending.current)
      pending.current = requestAnimationFrame(() => {
        pending.current = 0
        set(next.current)
      })
  }
  useEffect(() => () => cancelAnimationFrame(pending.current), [])
  const reset = () => change({ ...defaults, width: undefined })
  const commands: Command[] = [
    { name: 'Dock inspector left', icon: PanelLeft, run: () => change({ left: true }), active: layout.left },
    {
      name: 'Dock inspector right',
      icon: PanelRight,
      run: () => change({ left: false }),
      active: !layout.left,
    },
    {
      name: 'Use Studio accent',
      icon: Palette,
      run: () => change({ studio: !layout.studio }),
      active: layout.studio,
    },
    { name: 'Reset panel layout', icon: RotateCcw, run: reset },
  ]
  const compact = viewport <= 860
  return {
    layout,
    width,
    min,
    max,
    fit,
    change,
    reset,
    commit,
    open,
    compact,
    commands: compact ? commands.filter((c) => c.name === 'Use Studio accent') : commands,
  }
}
export const DockContext = createContext<ReturnType<typeof useDock> | null>(null)

export function DockEdge() {
  const dock = useContext(DockContext)
  const pointer = useRef<{ id: number; x: number; width: number; moved: boolean } | undefined>(undefined)
  if (!dock) return null
  const direction = dock.layout.left ? 1 : -1
  const resize = (x: number) => {
    const start = pointer.current
    if (!start) return
    const width = dock.fit(start.width + direction * (x - start.x))
    // A focus click must preserve auto-fit and any unclamped desktop preference.
    if (!start.moved && (Math.abs(x - start.x) < 2 || width === start.width)) return
    start.moved = true
    dock.change({ width }, true)
  }
  function finish(id: number) {
    if (pointer.current?.id === id) {
      const { moved } = pointer.current
      pointer.current = undefined
      if (moved) dock!.commit()
    }
  }
  return (
    <div
      className="dock-edge"
      role="separator"
      aria-label="Inspector width"
      tabIndex={0}
      aria-orientation="vertical"
      aria-valuemin={dock.min}
      aria-valuemax={dock.max}
      aria-valuenow={dock.width}
      aria-valuetext={dock.width + ' pixels'}
      title="Resize inspector · Double-click to fit · Right-click for layout"
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return
        e.preventDefault()
        e.currentTarget.focus({ preventScroll: true })
        e.currentTarget.setPointerCapture(e.pointerId)
        pointer.current = { id: e.pointerId, x: e.clientX, width: dock.width, moved: false }
      }}
      onPointerMove={(e) => {
        if (e.pointerId === pointer.current?.id) resize(e.clientX)
      }}
      onPointerUp={(e) => {
        if (e.pointerId === pointer.current?.id) resize(e.clientX)
        finish(e.pointerId)
      }}
      onLostPointerCapture={(e) => finish(e.pointerId)}
      onPointerCancel={(e) => finish(e.pointerId)}
      onDoubleClick={() => dock.change({ width: undefined })}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        dock.open()
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 8
        if (e.key === 'Home') dock.change({ width: dock.min })
        else if (e.key === 'End') dock.change({ width: dock.max })
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
          dock.change({ width: dock.fit(dock.width + (e.key === 'ArrowRight' ? 1 : -1) * direction * step) })
        else if (e.key === 'Enter' || e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) dock.open()
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    />
  )
}

export function DockSettings({ dock }: { dock: ReturnType<typeof useDock> }) {
  return (
    <div className="dock-settings">
      <p>
        Remembered for this editor on this device. A narrow screen uses a drawer without changing the desktop
        layout.
      </p>
      {!dock.compact && (
        <>
          <div role="group" aria-label="Inspector side">
            <button
              className="s-chip"
              aria-pressed={dock.layout.left}
              onClick={() => dock.change({ left: true })}
            >
              <PanelLeft size={16} /> Left
            </button>
            <button
              className="s-chip"
              aria-pressed={!dock.layout.left}
              onClick={() => dock.change({ left: false })}
            >
              <PanelRight size={16} /> Right
            </button>
          </div>
          <label>
            Inspector width · {dock.width} px
            <input
              type="range"
              min={dock.min}
              max={dock.max}
              value={dock.width}
              onChange={(e) => dock.change({ width: Number(e.target.value) })}
            />
          </label>
        </>
      )}
      <label>
        <input
          type="checkbox"
          checked={dock.layout.studio}
          onChange={(e) => dock.change({ studio: e.target.checked })}
        />{' '}
        Follow the Studio home accent
      </label>
      {dock.compact ? (
        <p>Switch to a wider window to move or resize the desktop inspector.</p>
      ) : (
        <>
          <p>
            Drag the inner edge or focus it and use the arrow keys. Hold Shift for larger steps. Double-click
            the edge to fit.
          </p>
          <button type="button" className="s-secondary" onClick={dock.reset}>
            Reset panel layout
          </button>
        </>
      )}
    </div>
  )
}
