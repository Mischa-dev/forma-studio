import { timing, meter } from './conductor'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Magnet, Minus, Plus, Play, RotateCcw, Square, Trash2, ScanLine } from 'lucide-react'
import { clamp, type Clip } from './model'
import { sourceBuffer, prepareClip } from './audioBuffers'
import { type S, Btn } from './ui'
import { drag, vol } from './utils'
import { Waveform } from './Arrangement'
import {
  type Anchor,
  type Rhythm,
  nativeSeconds,
  limitPin,
  quantizeAnchors,
  warpPosition,
  warpClip,
} from './warp'
import './flex.css'

const pct = (x: number) => x * 100 + '%'
const rounded = (n: number) => Number(n.toFixed(3))
const message = (e: unknown) => (e instanceof Error ? e.message : 'Could not analyze this audio.')

function useRhythm(clip: Clip, seconds: number) {
  const [info, setInfo] = useState<Rhythm & { samples: number }>()
  const [error, setError] = useState('')
  useEffect(() => {
    let worker: Worker | undefined,
      closed = false
    setError('')
    setInfo(undefined)
    sourceBuffer(new OfflineAudioContext(1, 1, 44100), clip.audio!)
      .then((buffer) => {
        if (closed) return
        const rate = buffer.sampleRate
        const start = Math.round((clip.offset || 0) * rate)
        const end = Math.min(buffer.length, start + Math.round(seconds * rate))
        const samples = buffer.length * buffer.numberOfChannels
        if (end <= start) throw new Error('This region contains no audio.')
        if ((end - start) * buffer.numberOfChannels > 64_000_000)
          throw new Error('Choose a shorter section for transient analysis.')
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => {
          const signal = buffer.getChannelData(i).slice(start, end)
          return clip.reverse ? signal.reverse() : signal
        })
        worker = new Worker(new URL('./rhythm.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }) => {
          if (!closed) setInfo({ ...data, samples })
          worker?.terminate()
        }
        worker.onerror = () => {
          if (!closed) setError('Could not analyze transients.')
          worker?.terminate()
        }
        worker.postMessage(
          { channels, rate, preferred: clip.sourceBpm },
          channels.map((channel) => channel.buffer),
        )
      })
      .catch((e) => {
        if (!closed) setError(message(e))
      })
    return () => {
      closed = true
      worker?.terminate()
    }
  }, [clip.audio, clip.reverse, clip.offset, clip.sourceBpm, seconds])
  return { info, error }
}

function usePreview(s: S['s'], parts: Clip[]) {
  const context = useRef<AudioContext | null>(null)
  const cursor = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing'>('idle')
  const tempo = s.project.bpm
  function stop() {
    if (context.current) void context.current.close()
    context.current = null
    setStatus('idle')
  }
  useEffect(
    () => () => {
      if (context.current) void context.current.close()
      context.current = null
    },
    [],
  )
  useEffect(() => {
    stop()
  }, [parts, tempo])
  useEffect(() => {
    if (s.playing || s.recording) stop()
  }, [s.playing, s.recording])
  async function preview() {
    if (status !== 'idle') return stop()
    if (!parts.length || s.recording) return
    if (s.playing) s.stop()
    const ctx = new AudioContext()
    context.current = ctx
    setStatus('loading')
    try {
      await ctx.resume()
      const map = timing(s.project)
      const cache = new Map<string, ReturnType<typeof prepareClip>>()
      const buffers = await Promise.all(
        parts.map((c) => {
          const bpm = c.sourceBpm || tempo
          const steady = map.steady(c.start, c.start + c.duration)
          const key = steady && !c.sourceTempos?.length ? 'bpm' + bpm / steady : 'at' + c.start
          if (!cache.has(key)) cache.set(key, prepareClip(ctx, c, s.project))
          return cache.get(key)!
        }),
      )
      if (context.current !== ctx) return
      const when = ctx.currentTime + 0.015
      const beats = parts.reduce((sum, c) => sum + c.duration, 0),
        total = map.span(parts[0].start, parts[0].start + beats)
      parts.forEach((clip, index) => {
        const { buffer, rate, stretch } = buffers[index]
        const source = ctx.createBufferSource(),
          gain = ctx.createGain()
        source.buffer = buffer
        source.playbackRate.value = rate
        const start = when + map.span(parts[0].start, clip.start),
          end = clip.start + clip.duration
        const length = map.span(clip.start, end)
        const offset = 'region' in buffers[index] ? 0 : (clip.offset ?? 0) * stretch
        const volume = (clip.gain ?? 1) * 0.62
        const attack = clamp(map.span(clip.start, clip.start + (clip.fadeIn || 0)), 0.001, length * 0.5)
        const release = clamp(map.span(end - (clip.fadeOut || 0), end), 0.004, length - attack)
        gain.gain.setValueAtTime(0, start)
        gain.gain.linearRampToValueAtTime(volume, start + attack)
        gain.gain.setValueAtTime(volume, start + length - release)
        gain.gain.linearRampToValueAtTime(0, start + length)
        source.connect(gain).connect(ctx.destination)
        source.start(
          start,
          clip.reverse && !('region' in buffers[index])
            ? Math.max(0, buffer.duration - offset - length * rate)
            : offset,
        )
        source.stop(start + length)
      })
      setStatus('playing')
      const tick = () => {
        if (context.current !== ctx) return
        if (ctx.currentTime >= when + total) return stop()
        if (cursor.current)
          cursor.current.style.left = pct(
            (map.advance(parts[0].start, Math.max(0, ctx.currentTime - when)) - parts[0].start) / beats,
          )
        requestAnimationFrame(tick)
      }
      tick()
    } catch (e) {
      if (context.current === ctx) {
        stop()
        s.tell(message(e))
      }
    }
  }
  return { cursor, preview, status, stop }
}

function FlexEditor({ s, clip }: S & { clip: Clip }) {
  const tempo = s.project.bpm,
    beats = meter(s.project).at(clip.start).size
  const seconds = nativeSeconds(clip, tempo)
  const original = clip.sourceTempos?.length
    ? clamp((60 * clip.duration) / seconds, 20, 400)
    : (clip.sourceBpm ?? tempo)
  const { info, error } = useRhythm(clip, seconds)
  const [bpm, setBpm] = useState(original)
  const [text, setText] = useState<string>()
  const [bars, setBars] = useState<string>()
  const [pins, setPins] = useState<Anchor[]>([])
  const [focus, select] = useState<number>()
  const [step, setStep] = useState(0.5)
  const [strength, setStrength] = useState(100)
  const [snap, setSnap] = useState(false)
  const [ripple, setRipple] = useState(false)
  const [normalize, setNormalize] = useState(false)
  const [zoom, setZoom] = useState(1)
  const waveform = useRef<HTMLDivElement>(null)
  const duration = (seconds * bpm) / 60
  const gain = normalize && info?.peak ? Math.min(2, 10 ** (-1 / 20) / info.peak) : clip.gain
  const current = focus !== undefined ? pins[focus] : undefined
  const moved = pins.some((pin) => Math.abs(pin.from - pin.to) > 0.00001)
  const changed = pins.length > 0 || normalize || Math.abs(bpm - original) > 0.00001
  const ends = clip.start + clip.duration
  const delta = duration - clip.duration
  const later = s.track.clips.filter((c) => c.id !== clip.id && c.start >= ends - 0.00001)
  const collision = later.some((c) => c.start < ends + delta - 0.00001)
  // The playback engine caches one stretched source per distinct tempo.
  // Short takes can support more independent markers than long recordings.
  const factor = (2 ** ((clip.pitch ?? 0) / 12) * bpm) / tempo
  const limit = info ? clamp(Math.floor(36_000_000 / (info.samples * Math.max(1, factor))) - 1, 0, 32) : 0
  const plan = useMemo(() => {
    try {
      const parts = warpClip(clip, tempo, bpm, pins, gain)
      if (info) {
        const variants = new Set(parts.map((p) => p.sourceBpm!))
        let size = 0
        for (const native of variants) size += (native / tempo) * info.samples * 2 ** ((clip.pitch ?? 0) / 12)
        if (size > 64_000_000 && (variants.size > 1 || Math.abs(bpm - tempo) > 0.00001))
          throw new Error('Use fewer pins or a shorter file for this stretch.')
      }
      return { parts, warning: '' }
    } catch (e) {
      return { parts: [], warning: message(e) }
    }
  }, [clip, tempo, bpm, pins, gain, info])
  const { cursor, preview, status, stop } = usePreview(s, plan.parts)
  const warning = plan.warning || (collision && !ripple ? 'Enable “Move later clips” to make room.' : '')
  const division = beats * Math.max(1, Math.ceil(duration / beats / 64))
  const columns = Math.ceil(duration / division)
  const spacing = Math.min(0.08, 0.04 / seconds)
  function setTempo(value: number) {
    if (!(value >= 20 && value <= 400)) {
      s.tell('Choose a source tempo from 20 to 400 BPM.')
      return
    }
    setBpm(value)
  }
  function finishBpm() {
    if (text !== undefined) setTempo(Number(text))
    setText(undefined)
  }
  function finishBars() {
    if (bars !== undefined) setTempo((Number(bars) * beats * 60) / seconds)
    setBars(undefined)
  }
  function reset() {
    stop()
    setBpm(original)
    setPins([])
    select(undefined)
    setNormalize(false)
    setRipple(false)
  }
  function drop(index: number) {
    setPins(pins.filter((_, i) => i !== index))
    select(undefined)
  }
  function pinHits() {
    if (!info?.hits.length || !limit) return pins
    const next = pins.slice()
    for (const from of info.hits) {
      if (next.length >= limit) break
      if (from < spacing || from > 1 - spacing || next.some((a) => Math.abs(a.from - from) < spacing))
        continue
      next.push({ from, to: warpPosition(from, pins) })
    }
    return next.sort((a, b) => a.from - b.from)
  }
  function grab(e: React.PointerEvent, index?: number) {
    if (e.button !== 0 || !waveform.current || !info) return
    e.stopPropagation()
    const rect = waveform.current.getBoundingClientRect()
    const to = clamp((e.clientX - rect.left) / rect.width, 0, 1)
    let draft = pins.slice()
    if (index === undefined) {
      let from = warpPosition(to, draft, true)
      let nearest = 8 / rect.width
      if (!e.shiftKey)
        for (const hit of info.hits) {
          const distance = Math.abs(warpPosition(hit, draft) - to)
          if (distance < nearest) {
            from = hit
            nearest = distance
          }
        }
      const near = draft.findIndex((a) => Math.abs(a.from - from) < spacing)
      if (near >= 0) index = near
      else {
        if (from <= spacing || from >= 1 - spacing) {
          s.tell('Place the marker farther from the edge.')
          return
        }
        if (pins.length >= limit) {
          s.tell(
            limit
              ? 'This take supports ' + limit + ' timing markers.'
              : 'Use a shorter file to add timing markers.',
          )
          return
        }
        const point = { from, to: warpPosition(from, draft) }
        draft.push(point)
        draft.sort((a, b) => a.from - b.from)
        index = draft.indexOf(point)
        setPins(draft)
      }
    }
    const i = index
    select(i)
    const anchor = draft[i]
    drag(e, (dx, _dy, event) => {
      let position = anchor.to + dx / rect.width
      if (snap && !event.shiftKey) position = (Math.round((position * duration) / step) * step) / duration
      const next = draft.slice()
      next[i] = { ...anchor, to: limitPin(draft, i, position, bpm) }
      setPins(next)
    })
  }
  function apply() {
    stop()
    if (warning || !plan.parts.length) return
    if (s.track.clips.length + pins.length > 2048) {
      s.tell('This track has reached its clip limit.')
      return
    }
    const clips = s.track.clips.flatMap((c) => {
      if (c.id === clip.id) return plan.parts
      if (ripple && c.start >= ends - 0.00001) return [{ ...c, start: Math.max(0, c.start + delta) }]
      return [c]
    })
    if (clips.some((c) => c.start + c.duration > 32768)) {
      s.tell('Choose a shorter length.')
      return
    }
    if (!s.modTrack(s.track, { clips })) return
    reset()
    s.tell(
      pins.length
        ? 'Timing applied in ' + plan.parts.length + ' editable regions.'
        : 'Audio timing and level applied.',
    )
  }
  return (
    <div className="flex-time">
      <section className="flex-setup">
        <div className="flex-detected">
          <strong>Detected</strong>
          <button
            title={
              info?.bpm
                ? 'Use estimated source tempo · ' + Math.round(100 * info.confidence) + '% pulse match'
                : error
            }
            disabled={!info?.bpm}
            onClick={() => info?.bpm && setTempo(info.bpm)}
          >
            {info?.bpm ? info.bpm + ' BPM' : error ? 'Unavailable' : info ? 'No pulse' : 'Analyzing…'}
          </button>
        </div>
        <div className="flex-number">
          <label>
            Source BPM
            <input
              aria-label="Source BPM"
              type="number"
              min={20}
              max={400}
              step="any"
              value={text ?? rounded(bpm)}
              onChange={(e) => {
                setText(e.target.value)
                const v = Number(e.target.value)
                if (v >= 20 && v <= 400) setBpm(v)
              }}
              onBlur={finishBpm}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
            />
          </label>
          <button title="Half tempo" disabled={bpm < 40} onClick={() => setTempo(bpm * 0.5)}>
            ÷2
          </button>
          <button title="Double tempo" disabled={bpm > 200} onClick={() => setTempo(bpm * 2)}>
            ×2
          </button>
        </div>
        <div className="flex-number">
          <label>
            Fit to bars
            <input
              aria-label="Fit to bars"
              type="number"
              min={0.0625}
              step="any"
              value={bars ?? rounded(duration / beats)}
              onChange={(e) => {
                setBars(e.target.value)
                const v = (Number(e.target.value) * beats * 60) / seconds
                if (v >= 20 && v <= 400) setBpm(v)
              }}
              onBlur={finishBars}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
            />
          </label>
          <button title="Half length" disabled={bpm < 40} onClick={() => setTempo(bpm * 0.5)}>
            ½
          </button>
          <button title="Double length" disabled={bpm > 200} onClick={() => setTempo(bpm * 2)}>
            ×2
          </button>
        </div>
        <label title="Aim for a −1 dBFS source peak with up to +6 dB gain">
          <input
            type="checkbox"
            checked={normalize}
            disabled={!info?.peak}
            onChange={(e) => setNormalize(e.target.checked)}
          />
          Normalize <small>{vol(gain ?? 1)}</small>
        </label>
        <label title="Shift following clips on this track by the change in length">
          <input
            type="checkbox"
            checked={ripple}
            disabled={!later.length}
            onChange={(e) => setRipple(e.target.checked)}
          />
          Move later clips
        </label>
        <button className="flex-apply" disabled={!changed || !!warning || s.recording} onClick={apply}>
          <Check size={14} />
          Apply timing
        </button>
      </section>
      <div className="flex-draft">
        <div className="flex-top">
          <strong>{clip.name}</strong>
          <small>
            {seconds.toFixed(2)} s → {((duration * 60) / tempo).toFixed(2)} s
          </small>
          <div className="grow" />
          <Btn label="Reset timing" icon={RotateCcw} size={13} disabled={!changed} onClick={reset}>
            Reset
          </Btn>
          <Btn
            label="Preview timing"
            icon={status === 'idle' ? Play : Square}
            size={12}
            active={status !== 'idle'}
            disabled={!plan.parts.length || s.recording}
            onClick={preview}
          >
            {status === 'loading' ? 'Preparing…' : status === 'playing' ? 'Stop' : 'Preview'}
          </Btn>
          <Btn
            label="Zoom out timing"
            icon={Minus}
            size={13}
            disabled={zoom === 1}
            onClick={() => setZoom(zoom / 2)}
          />
          <Btn
            label="Zoom in timing"
            icon={Plus}
            size={13}
            disabled={zoom === 32}
            onClick={() => setZoom(zoom * 2)}
          />
        </div>
        <div className="flex-scroll">
          <div
            className="flex-wave"
            ref={waveform}
            style={{ width: pct(zoom) }}
            onPointerDown={(e) => grab(e)}
          >
            {Array.from({ length: columns }, (_, i) => (
              <div
                className="flex-axis"
                key={i}
                style={{ left: pct((i * division) / duration), width: pct(division / duration) }}
              >
                <small>{(i * division) / beats + 1}</small>
                {Array.from({ length: beats - 1 }, (_, j) => (
                  <div key={j} style={{ left: pct((j + 1) / beats) }} />
                ))}
              </div>
            ))}
            {(plan.parts.length ? plan.parts : [clip]).map((part, i) => (
              <div
                className="flex-segment"
                key={i}
                style={{
                  left: pct((part.start - clip.start) / duration),
                  width: pct(part.duration / duration),
                }}
              >
                <Waveform peaks={part.peaks ?? []} reverse={part.reverse} />
              </div>
            ))}
            {info?.hits.slice(0, 128).map((x) => (
              <div key={x} className="flex-onset" style={{ left: pct(warpPosition(x, pins)) }} />
            ))}
            {pins.map((pin, i) => (
              <button
                className={'flex-pin' + (focus === i ? ' selected' : '')}
                key={pin.from}
                style={{ left: pct(pin.to) }}
                title={'Timing marker ' + (i + 1) + ' · Drag to move · Double-click to remove'}
                aria-label={'Timing marker ' + (i + 1)}
                onPointerDown={(e) => grab(e, i)}
                onFocus={() => select(i)}
                onDoubleClick={() => drop(i)}
                onKeyDown={(e) => {
                  if (e.key === 'Delete' || e.key === 'Backspace') {
                    e.preventDefault()
                    e.stopPropagation()
                    drop(i)
                  }
                  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    e.preventDefault()
                    const to =
                      pin.to + (e.key === 'ArrowLeft' ? -1 : 1) * (snap ? step / duration : 0.005 / seconds)
                    setPins(
                      pins.map((p, index) => (index === i ? { ...p, to: limitPin(pins, i, to, bpm) } : p)),
                    )
                  }
                }}
              />
            ))}
            {status === 'playing' && <div ref={cursor} className="flex-cursor" />}
          </div>
        </div>
        <div className="flex-actions">
          <Btn
            label="Pin detected transients"
            icon={ScanLine}
            disabled={!info?.hits.length || pins.length >= limit}
            size={14}
            onClick={() => {
              setPins(pinHits())
              select(undefined)
            }}
          >
            Pin hits
          </Btn>
          <Btn
            label="Snap timing markers"
            icon={Magnet}
            disabled={!limit}
            size={14}
            active={snap}
            onClick={() => setSnap(!snap)}
          />
          <select aria-label="Timing grid" value={step} onChange={(e) => setStep(Number(e.target.value))}>
            <option value={1}>1/4</option>
            <option value={0.5}>1/8</option>
            <option value={0.25}>1/16</option>
            <option value={0.125}>1/32</option>
            <option value={1 / 3}>1/8T</option>
          </select>
          <input
            aria-label="Timing strength"
            title="Quantize strength"
            type="range"
            value={strength}
            onChange={(e) => setStrength(Number(e.target.value))}
          />
          <small>{strength}%</small>
          <button
            className="flex-quantize"
            disabled={!limit || (!pins.length && !info?.hits.length)}
            onClick={() =>
              setPins(quantizeAnchors(pins.length ? pins : pinHits(), bpm, duration, step, strength / 100))
            }
          >
            Quantize
          </button>
          <div className="grow" />
          <small>
            {pins.length} pin{pins.length === 1 ? '' : 's'}
          </small>
          <Btn
            label="Remove timing marker"
            icon={Trash2}
            size={14}
            disabled={focus === undefined}
            onClick={() => focus !== undefined && drop(focus)}
          />
        </div>
        <div className={'flex-hint' + (warning || error ? ' warning' : '')}>
          {warning ||
            error ||
            (current
              ? 'Marker ' +
                (focus! + 1) +
                ' · ' +
                (current.from * seconds).toFixed(3) +
                ' s → ' +
                ((current.to * duration * 60) / tempo).toFixed(3) +
                ' s'
              : moved
                ? 'Apply to create separate editable regions.'
                : 'Click to pin a hit, then drag it onto the beat. Double-click to remove.')}
        </div>
      </div>
    </div>
  )
}

export default function Flex({ s }: S) {
  const c = s.clip
  if (!c?.audio)
    return (
      <div className="empty">
        Choose an audio clip to adjust its timing.
        <button onClick={() => s.fileInput.current?.click()}>Import audio</button>
        <button onClick={() => s.record(true)}>Record microphone</button>
      </div>
    )
  return <FlexEditor key={[c.id, c.duration, c.sourceBpm, c.offset, c.reverse].join('/')} clip={c} s={s} />
}
