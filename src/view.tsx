import { memo, useRef, type ComponentType } from 'react'
import type { Studio } from './studio'

// useStudio returns a new object on every render, so handing it straight to a
// component redraws that component after every edit anywhere in the song. A
// live component is instead given a view that remembers which fields it read,
// and draws again only when one of those (or another prop) has changed.
//
// Nothing has to be listed by hand. A field that a component starts to read is
// followed from then on, including by the children it passes the view to.

/** The studio with functions that keep their identity and always run the latest version. */
export function useSteady(studio: Studio): Studio {
  const latest = useRef(studio)
  latest.current = studio
  const calls = useRef(new Map<string, unknown>())
  const prefs = useRef(studio.prefs)
  // This one is read while drawing, so its result has to follow the preferences.
  if (prefs.current !== studio.prefs) calls.current.delete('keyFor')
  prefs.current = studio.prefs
  // Undo steps are pushed into the same arrays. Follow the song they belong to.
  const steps = useRef({
    project: studio.project,
    source: studio.history,
    value: { ...studio.history },
  })
  if (steps.current.project !== studio.project || steps.current.source !== studio.history)
    steps.current = {
      project: studio.project,
      source: studio.history,
      value: { ...studio.history },
    }
  const steady: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(studio)) {
    if (typeof value !== 'function') {
      steady[key] = value
      continue
    }
    if (!calls.current.has(key))
      calls.current.set(key, (...args: unknown[]) =>
        (latest.current[key as keyof Studio] as (...args: unknown[]) => unknown)(...args),
      )
    steady[key] = calls.current.get(key)
  }
  steady.history = steps.current.value
  return steady as Studio
}

/** One consistent look at the studio: a field keeps the value it had when first read. */
export class View {
  private seen = new Map<PropertyKey, unknown>()
  readonly studio: Studio
  constructor(private source: { current: Studio }) {
    const { seen } = this
    this.studio = new Proxy({} as Studio, {
      get(_, key) {
        if (!seen.has(key)) seen.set(key, Reflect.get(source.current, key))
        return seen.get(key)
      },
    })
  }
  /** Whether everything read so far is still the same. */
  get fresh() {
    for (const [key, value] of this.seen)
      if (!Object.is(Reflect.get(this.source.current, key), value)) return false
    return true
  }
}

export function live<P extends { s: Studio }>(Component: ComponentType<P>) {
  const Inner = memo(Component) as unknown as ComponentType<P>
  function Live(props: P) {
    const source = useRef(props.s)
    source.current = props.s
    const view = useRef<View | null>(null)
    if (!view.current?.fresh) view.current = new View(source)
    return <Inner {...props} s={view.current.studio} />
  }
  Live.displayName = 'Live(' + (Component.displayName || Component.name) + ')'
  return Live
}
