import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'

// Save, find a command and project notes are shared across all workspaces.
// Let the existing handlers run them, but keep editing keys in the panel.
export function projectShortcut(e: KeyboardEvent) {
  if (e.isComposing || e.shiftKey || !(e.metaKey || e.ctrlKey)) return false
  const k = e.key.toLowerCase()
  return e.altKey ? k === 'm' : k === 's' || k === 'k'
}

// The workspace switcher is inline, but the other two panels use portals.
// Keep their buttons in the same keyboard order, right after the trigger.
export function useButtonPanel(label: string) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, show] = useState(false)
  const edge = useRef<'first' | 'last' | null>(null)
  function close(click?: Pick<MouseEvent, 'detail'>) {
    // A mouse choice returns to editing: Space should play, not reopen the
    // popup. Keyboard/assistive activation, Escape and modal editors still
    // return to the trigger so the next Tab continues through the toolbar.
    const restore = !click?.detail || button.current?.closest('dialog[open]')
    if (
      restore &&
      (panel.current?.contains(document.activeElement) || document.activeElement === document.body)
    )
      button.current?.focus({ preventScroll: true })
    show(false)
  }
  const buttons = () =>
    Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? []).filter(
      (node) => node.getClientRects().length,
    )
  useLayoutEffect(() => {
    if (!open) return
    if (edge.current)
      buttons()
        .at(edge.current === 'last' ? -1 : 0)
        ?.focus()
    edge.current = null
    const outside = (e: Event) => {
      if (!button.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node))
        show(false)
    }
    document.addEventListener('keydown', keys, true)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      document.removeEventListener('keydown', keys, true)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [open])

  function triggerKey(e: ReactKeyboardEvent) {
    if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      edge.current = e.key === 'ArrowUp' ? 'last' : 'first'
      show(true)
    } else if (e.key !== ' ' && e.key !== 'Enter') return
    e.stopPropagation()
  }

  function keys(e: KeyboardEvent) {
    // A click on a disabled row can return focus to the document. Capture
    // keys before they reach either the piano roll or the window shortcuts.
    if (
      e.target !== document.body &&
      !panel.current?.contains(e.target as Node) &&
      !button.current?.contains(e.target as Node)
    )
      return
    if (projectShortcut(e)) {
      // Global project commands are unavailable inside a modal. Dismissing
      // its panel here would expose the shortcut to the dialog's editor.
      if (!button.current?.closest('dialog[open]')) return close()
      e.preventDefault()
    }
    e.stopPropagation()
    if (e.key === 'Backspace' || e.key === 'Delete') e.preventDefault()
    const arrow = e.key === 'ArrowDown' || e.key === 'ArrowUp'
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      return
    }
    if (!arrow && e.key !== 'Home' && e.key !== 'End' && e.key !== 'Tab') return
    const nodes = buttons()
    const i = nodes.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Tab') {
      if (e.shiftKey && i === 0) {
        e.preventDefault()
        button.current?.focus()
      } else if (!e.shiftKey && i === -1 && nodes.length) {
        e.preventDefault()
        nodes[0].focus()
      } else if (e.shiftKey ? i === -1 : i === nodes.length - 1) {
        // Let the browser move to the control before/after the trigger.
        button.current?.focus({ preventScroll: true })
        close()
      }
      return
    }
    e.preventDefault()
    if (e.key === 'Home' || e.key === 'End') nodes.at(e.key === 'Home' ? 0 : -1)?.focus()
    else if (e.key === 'ArrowUp') nodes.at(i <= 0 ? -1 : i - 1)?.focus()
    else nodes.at(i + 1 === nodes.length ? 0 : i + 1)?.focus()
  }

  return {
    open,
    close,
    button,
    panel,
    triggerProps: {
      ref: button,
      'aria-label': label,
      'aria-expanded': open,
      'aria-controls': open ? id : undefined,
      onKeyDown: triggerKey,
      onClick: () => {
        button.current?.focus({ preventScroll: true })
        show(!open)
      },
    },
    panelProps: { ref: panel, id, role: 'group', 'aria-label': label },
  }
}
