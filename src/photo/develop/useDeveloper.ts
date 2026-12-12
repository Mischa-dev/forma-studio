import { useEffect, useRef, useState } from 'react'
import type { Workbench } from '../../suite/workbench'
import { errorText } from '../../suite/model'
import { download } from '../../suite/media'
import { openSource, place, type OpenSource } from './place'
import { type Settings, type Request, type Report, type Proof } from './profile'

type Loaded = Extract<Report, { type: 'loaded' }>
type Progress = Extract<Report, { type: 'progress' }>
type Output = { settings: Settings; retain: boolean; copy: boolean; resize: boolean; download: boolean }
function setup(file?: File) {
  return file && file.size > 64 * 1024 ** 2
}
export function useDeveloper(w: Workbench, origin: OpenSource, name: string, close: () => void) {
  const worker = useRef<Worker | undefined>(undefined)
  const [loaded, ready] = useState<Loaded>()
  const [proof, show] = useState<Proof>()
  const [busy, progress] = useState<Progress>()
  const [printing, setPrint] = useState(false)
  const [error, warn] = useState('')
  const [small, half] = useState(!!setup(origin.file))
  const [retry, again] = useState(0)
  const output = useRef<Output | undefined>(undefined)
  const rendering = useRef(false)
  const next = useRef<Request | undefined>(undefined)
  const timer = useRef<number | undefined>(undefined)
  const serial = useRef(0)
  const active = useRef(true)
  const current = useRef(close)
  current.current = close
  function tryNext() {
    if (rendering.current || output.current || !worker.current || !next.current) return
    rendering.current = true
    worker.current.postMessage(next.current)
    next.current = undefined
  }
  function render(settings: Settings, mask?: string, clip?: boolean) {
    const id = ++serial.current
    const request: Request = { type: 'preview', settings, clip, mask, serial: id, fast: true }
    next.current = request
    tryNext()
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      next.current = { ...request, fast: false }
      tryNext()
    }, 200)
  }
  function finish() {
    progress(undefined)
    output.current = undefined
    setPrint(false)
  }
  function fail(message: string) {
    finish()
    rendering.current = false
    warn(message)
  }
  useEffect(() => {
    ready(undefined)
    show(undefined)
    warn('')
    setPrint(false)
    active.current = true
    next.current = undefined
    output.current = undefined
    rendering.current = false
    progress({ type: 'progress', message: 'Opening original…', value: 0.03 })
    const engine = new Worker(new URL('./develop.worker.ts', import.meta.url), { type: 'module' })
    worker.current = engine
    engine.onerror = () => fail('Image processing could not start. Try a smaller image or reload Photo.')
    engine.onmessage = ({ data }: MessageEvent<Report>) => {
      if (data.type === 'error') {
        fail(data.message)
        return
      }
      if (data.type === 'loaded') {
        ready(data)
        show(data.before)
        progress(undefined)
        return
      }
      if (data.type === 'progress') {
        progress(data)
        return
      }
      if (data.type === 'preview') {
        rendering.current = false
        // Keep the most recent completed proof on the screen while the slider
        // is in motion, and discard intermediate pending requests.
        if (!output.current) show(data.proof)
        tryNext()
        return
      }
      const job = output.current
      if (!job) return
      if (job.download) {
        download(data.print, name.replace(/\.[^.]+$/, '').slice(0, 180) + ' · 16-bit.png')
        finish()
        tryNext()
        return
      }
      if (!readyRef.current) {
        fail('Reopen this image to develop it.')
        return
      }
      progress({ type: 'progress', message: 'Placing print…', value: 1 })
      void place(
        w,
        origin,
        name,
        readyRef.current,
        data,
        job.settings,
        job.copy,
        job.resize,
        () => worker.current === engine,
      )
        .then(() => {
          if (active.current && worker.current === engine) current.current()
        })
        .catch((e) => {
          if (worker.current === engine) fail(errorText(e))
        })
    }
    void openSource(w, origin, small)
      .then((input) => {
        if (worker.current === engine) engine.postMessage({ type: 'load', input } satisfies Request)
      })
      .catch((e) => {
        if (worker.current === engine) fail(errorText(e))
      })
    return () => {
      active.current = false
      clearTimeout(timer.current)
      worker.current = undefined
      engine.terminate()
    }
  }, [w, origin, small, retry])
  const readyRef = useRef(loaded)
  readyRef.current = loaded
  function print(job: Output) {
    if (!loaded || !worker.current || output.current) return
    output.current = job
    setPrint(true)
    warn('')
    progress({ type: 'progress', message: 'Preparing print…', value: 0 })
    worker.current.postMessage({ type: 'print', ...job } satisfies Request)
  }
  return {
    loaded,
    proof,
    busy,
    error,
    printing,
    print,
    render,
    warn,
    small,
    half,
    retry: () => again((n) => n + 1),
  }
}
