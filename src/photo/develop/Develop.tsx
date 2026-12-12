import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import {
  Check,
  Download,
  Camera,
  Undo2,
  Redo2,
  RotateCcw,
  WandSparkles,
  LoaderCircle,
  TriangleAlert,
  X,
} from 'lucide-react'
import { Modal, IconButton, Tabs, Help } from '../../suite/widgets'
import type { Workbench } from '../../suite/workbench'
import { errorText } from '../../suite/model'
import { localKey } from '../../home'
import { neutral, type Settings, type UV, type Pin } from './profile'
import { neutralPoint } from './dsp'
import { type OpenSource } from './place'
import { useDeveloper } from './useDeveloper'
import { Preview, Graph, type Compare } from './Preview'
import { Adjust, Masks, Profiles, type Panel, type Modify, modes } from './Controls'
import './develop.css'

function useChanges(initial: Settings) {
  const [settings, set] = useState(initial)
  const history = useRef({ back: [] as Settings[], forward: [] as Settings[], key: '', stamp: 0 })
  const h = history.current
  const modify: Modify = (patch, key = '') => {
    const now = performance.now()
    if (!key || key !== h.key || now - h.stamp > 450) {
      h.back.push(settings)
      if (h.back.length > 60) h.back.shift()
    }
    h.forward = []
    h.key = key
    h.stamp = now
    set({ ...settings, ...patch })
  }
  function travel(forward = false) {
    const a = forward ? h.forward : h.back,
      b = forward ? h.back : h.forward
    const step = a.pop()
    if (step) {
      b.push(settings)
      h.key = ''
      set(step)
    }
  }
  return { settings, modify, travel, undo: !!h.back.length, redo: !!h.forward.length }
}

type Props = { w: Workbench; origin: OpenSource; close: () => void }
export default function Develop({ w, origin, close }: Props) {
  const { file, layer } = origin
  const name = file?.name || layer?.name || 'Photo'
  const dev = useDeveloper(w, origin, name, close)
  const { loaded, proof, busy, printing, error, warn, print } = dev
  const { settings, modify, travel, undo, redo } = useChanges(layer?.develop?.settings || neutral)
  const [panel, tab] = useState<Panel>('Light')
  const [mask, choose] = useState('')
  const [overlay, show] = useState(false)
  const [clip, flag] = useState(false)
  const [brush, size] = useState(0.04),
    [erase, tool] = useState(false)
  const [picker, sample] = useState(false)
  const [compare, mode] = useState<Compare>('After')
  const [retain, keep] = useState(true)
  const [resize, match] = useState(!file ? false : !w.d.items.length)
  const [copy, duplicate] = useState(!!layer?.locked)
  const controls = useRef<HTMLDivElement>(null)
  const pin = panel === 'Masks' ? settings.pins.find((p) => p.id === mask) || settings.pins.at(-1) : undefined
  const raw = !!(file || layer?.develop?.linear)
  const toggle = () => {
    flag(!clip)
    show(false)
  }
  const tint = () => {
    show(!overlay)
    flag(false)
  }
  const sampler = () => {
    sample(!picker)
    mode('After')
  }
  function pick(id: string) {
    choose(id)
    mode('After')
    sample(false)
    show(!!id)
    flag(false)
  }
  function patch(p: Partial<Pin>, key?: string) {
    if (!pin) return
    modify(
      { pins: settings.pins.map((q) => (q === pin ? { ...q, ...p } : q)) },
      key ? pin.id + key : undefined,
    )
    if (
      p.exposure !== undefined ||
      p.contrast !== undefined ||
      p.warmth !== undefined ||
      p.saturation !== undefined ||
      p.tint !== undefined
    )
      show(false)
  }
  function balance(p: UV) {
    if (!loaded) return
    try {
      modify(neutralPoint(loaded.before, p))
      sample(false)
      tab('Color')
      warn('')
    } catch (e) {
      warn(errorText(e))
    }
  }
  function section(value: Panel) {
    tab(value)
    sample(false)
    if (value === 'Masks') mode('After')
  }
  useLayoutEffect(() => {
    controls.current?.scrollTo(0, 0)
  }, [panel])
  useEffect(() => {
    if (loaded) dev.render(settings, overlay ? pin?.id : undefined, clip)
  }, [loaded, settings, pin?.id, overlay, clip])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (printing || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        travel(e.shiftKey)
        return
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return
      if (e.key === '\\') mode(compare === 'Before' ? 'After' : 'Before')
      else if (e.key === 'j') toggle()
      else if (e.key === 'o' && pin) tint()
      else if (e.key === 'i') sampler()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const submit = (download = false) =>
    print({ settings, copy, resize, retain: !!file && retain && !download, download })
  const halfSize = file && (
    <label title="Reopen from camera at half the width and height">
      <input
        type="checkbox"
        checked={dev.small}
        disabled={printing}
        onChange={(e) => dev.half(e.target.checked)}
      />
      Half size
    </label>
  )
  const warning = error && (
    <div className="pd-warning" role="alert">
      <TriangleAlert size={15} />
      <span>{error}</span>
      <IconButton label="Dismiss error" icon={X} run={() => warn('')} />
    </div>
  )
  const meter = busy && (
    <div className="pd-meter" role="status">
      <LoaderCircle size={23} />
      <strong>{busy.message}</strong>
      <progress value={busy.value} max={1} />
      {printing && (
        <button className="s-chip" onClick={close}>
          Cancel and close
        </button>
      )}
    </div>
  )
  return (
    <Modal
      title={file ? 'Develop RAW' : 'Develop'}
      subtitle="FORMA / PHOTO"
      width={1250}
      close={close}
      cls="pd-modal"
    >
      {loaded && proof ? (
        <div className="pd-desk">
          <div className="pd-tools">
            <div className="pd-source">
              <span className="pd-badge">{raw ? 'RAW' : 'RGB'} · 16</span>
              <div>
                <b title={name}>{name}</b>
                <small>
                  {loaded.width} × {loaded.height} · {loaded.info}
                </small>
              </div>
            </div>
            <IconButton label="Undo adjustment" icon={Undo2} run={() => travel()} disabled={!undo} />
            <IconButton label="Redo adjustment" icon={Redo2} run={() => travel(true)} disabled={!redo} />
            <IconButton
              label="Reset development"
              icon={RotateCcw}
              run={() => {
                modify(neutral)
                show(false)
                sample(false)
                flag(false)
              }}
            >
              Reset
            </IconButton>
            <button
              className="s-secondary"
              onClick={() => {
                modify(loaded.auto)
                section('Light')
                mode('After')
              }}
            >
              <WandSparkles size={15} />
              Auto light
            </button>
          </div>
          <Preview
            before={loaded.before}
            proof={proof}
            dimensions={[loaded.width, loaded.height]}
            pin={pin}
            pins={settings.pins}
            set={patch}
            pick={pick}
            compare={compare}
            mode={mode}
            sample={picker ? balance : undefined}
            sampler={sampler}
            clip={clip}
            toggle={toggle}
            brush={brush}
            erase={erase}
            overlay={overlay}
            tint={tint}
          />
          <div className="pd-controls">
            <Graph data={proof.hist} clip={clip} toggle={toggle} />
            <Profiles settings={settings} set={modify} storage={localKey() + '-profiles-1'} warn={warn} />
            <Tabs options={modes} value={panel} set={section} label="Develop controls" />
            <div className="pd-scroll" ref={controls}>
              {panel === 'Masks' ? (
                <Masks
                  s={settings}
                  pin={pin}
                  pick={pick}
                  set={modify}
                  patch={patch}
                  overlay={overlay}
                  tint={tint}
                  brush={brush}
                  size={size}
                  erase={erase}
                  tool={tool}
                />
              ) : (
                <Adjust mode={panel} s={settings} set={modify} />
              )}
            </div>
          </div>
          <div className="pd-actions">
            <div className="pd-options">
              {halfSize}
              {file && (
                <label>
                  <input type="checkbox" checked={retain} onChange={(e) => keep(e.target.checked)} />
                  Keep editable master
                </label>
              )}
              {file && (!w.d.items.length || resize) && (
                <label>
                  <input type="checkbox" checked={resize} onChange={(e) => match(e.target.checked)} />
                  Match canvas
                </label>
              )}
              {layer && (
                <label>
                  <input
                    type="checkbox"
                    disabled={layer.locked}
                    checked={copy}
                    onChange={(e) => duplicate(e.target.checked)}
                  />
                  New layer
                </label>
              )}
              <Help>
                {file
                  ? retain
                    ? 'The project includes a 16-bit master without camera metadata.'
                    : 'Only the developed image will be saved in this project.'
                  : layer?.locked
                    ? 'The original is locked. A print will be added above it.'
                    : 'The original stays editable. Existing masks, transforms and effects apply after development.'}
              </Help>
            </div>
            <div className="s-strip">
              <button
                className="s-secondary"
                disabled={printing}
                onClick={() => submit(true)}
                aria-label="Download 16-bit PNG"
              >
                <Download size={15} />
                16-bit PNG
              </button>
              <button className="s-action" disabled={printing} onClick={() => submit()}>
                <Check size={16} />
                {file || copy ? 'Add print' : 'Apply changes'}
              </button>
            </div>
          </div>
          {warning}
          {meter}
        </div>
      ) : (
        <div className="pd-start">
          {busy ? (
            meter
          ) : (
            <>
              <Camera size={37} />
              <strong>{name}</strong>
              {warning}
              <div className="s-strip">
                {halfSize}
                <button className="s-secondary" onClick={dev.retry}>
                  Try again
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}
