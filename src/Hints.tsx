import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { hintFor, type Hint } from './hintText'

const target = '[data-hint],[title]'
/** Hover hints for the whole Music screen. They replace the browser's own small,
 * slow tooltips, and give the shortcut from the layout in use. */
export default function Hints({ keyFor }: { keyFor: (id: string) => string }) {
  const [shown, show] = useState<{ hint: Hint; at: DOMRect } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let over: Element | null = null
    let title: string | null = null
    let timer = 0
    let closed = 0
    const hide = () => {
      clearTimeout(timer)
      // The title is only set aside so that the browser does not show it as well.
      if (over && title !== null && !over.getAttribute('title')) over.setAttribute('title', title)
      over = title = null
      show((old) => {
        if (old) closed = performance.now()
        return null
      })
    }
    const enter = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.buttons) return
      const el = e.target instanceof Element ? e.target.closest(target) : null
      if (el === over) return
      hide()
      if (!el) return
      const label = el.getAttribute('data-hint') || el.getAttribute('title')
      if (!label || el.getAttribute('aria-expanded') === 'true') return
      over = el
      title = el.getAttribute('title')
      if (title !== null) el.setAttribute('title', '')
      const button = el.matches('button,input,[role=slider]')
      const wait = performance.now() - closed < 300 && button ? 60 : button ? 450 : 900
      timer = window.setTimeout(() => {
        if (el.isConnected) show({ hint: hintFor(label), at: el.getBoundingClientRect() })
      }, wait)
    }
    const leave = (e: PointerEvent) => {
      if (!e.relatedTarget) hide()
    }
    document.addEventListener('pointerover', enter)
    document.addEventListener('pointerout', leave)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('keydown', hide, true)
    document.addEventListener('wheel', hide, { capture: true, passive: true })
    window.addEventListener('blur', hide)
    return () => {
      hide()
      document.removeEventListener('pointerover', enter)
      document.removeEventListener('pointerout', leave)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('keydown', hide, true)
      document.removeEventListener('wheel', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [])
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !shown) return
    const { at } = shown
    const { width, height } = el.getBoundingClientRect()
    const below = at.bottom + 8 + height < window.innerHeight
    el.style.left =
      Math.max(8, Math.min(at.x + at.width / 2 - width / 2, window.innerWidth - width - 8)) + 'px'
    el.style.top = (below ? at.bottom + 8 : Math.max(8, at.top - height - 8)) + 'px'
  }, [shown])
  if (!shown) return null
  const { title, text, command } = shown.hint
  const keys = command && keyFor(command)
  return createPortal(
    <div className="hint-card" ref={box} aria-hidden="true">
      <b>
        {title}
        {keys && <kbd>{keys}</kbd>}
      </b>
      {text && <span>{text}</span>}
    </div>,
    document.body,
  )
}
