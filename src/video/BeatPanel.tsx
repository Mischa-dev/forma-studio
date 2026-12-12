import { useState, useEffect, useRef } from 'react'
import { ArrowLeft, ArrowRight, AudioLines, LoaderCircle, Film, Plus, Flag } from 'lucide-react'
import type { Desk } from './Desk'
import { type Source, timecode, errorText, round } from '../suite/model'
import { getPeaks } from '../suite/media'
import { IconButton, Tabs, Num, Select, Modal, Help, cx } from '../suite/widgets'
import {
  type Montage,
  type BeatMode,
  type Analysis,
  cutsFor,
  phaseOf,
  detectRhythm,
  assemble,
  limit,
} from './beats'
import { audioInRange, mix } from './mix'
import { usePlayer } from './Player'

const rates = [0.25, 0.5, 1, 2, 4, 8, 16]
export function BeatPanel({ desk }: { desk: Desk }) {
  const { d, w, player: p } = desk
  const state = usePlayer(p)
  const [a, b] = p.range
  const [range, chooseRange] = useState<'In / Out' | 'Sequence'>(
    state.from || state.to ? 'In / Out' : 'Sequence',
  )
  const [from, to] = range === 'In / Out' ? [a, b] : [0, Math.max(p.duration, p.duration ? 0 : 16)]
  const assets = d.sources.filter((s) => s.width && s.height)
  const [ids, order] = useState(() => assets.map((s) => s.id))
  const selected = ids.map((k) => assets.find((s) => s.id === k)).filter((s): s is Source => !!s)
  const length = to - from
  const [bpm, tempo] = useState(d.bpm),
    [phase, offset] = useState(0),
    [every, beats] = useState(4)
  const [mode, choose] = useState<BeatMode>('Tempo')
  const [result, set] = useState<'Montage' | 'Markers only'>(assets.length ? 'Montage' : 'Markers only')
  const [marker, mark] = useState(false),
    [motion, move] = useState(true)
  const [fit, fill] = useState<Montage['fit']>('cover'),
    [style, effect] = useState<Montage['style']>('Cut')
  const [busy, load] = useState(false),
    [warning, warn] = useState('')
  const [analysis, measured] = useState<Analysis & { peaks: number[] }>()
  const controller = useRef<AbortController | undefined>(undefined)
  const music = audioInRange(d, from, to)
  const available = music.length > 0 && length <= 180
  const score = analysis?.start === from && analysis?.seconds === length ? analysis : undefined
  const close = () => desk.set({ sheet: undefined })
  const times = cutsFor(d, { from, to, bpm, phase, mode, every, hits: score?.hits })
  const shots = Math.max(0, times.length - 1)
  const enabled =
    shots > 0 &&
    shots <= limit &&
    (mode !== 'Accents' || score?.hits.length) &&
    (result === 'Markers only' || selected.length > 0)
  const quality = score?.bpm
    ? String(score.bpm) + ' BPM · ' + Math.round(score.confidence * 100) + '% match'
    : 'No clear pulse'
  async function analyze() {
    controller.current?.abort()
    const ctrl = (controller.current = new AbortController())
    load(true)
    warn('')
    try {
      const buffer = await mix(w.media, d, from, length, ctrl.signal)
      const info = await detectRhythm(buffer, bpm, ctrl.signal)
      const hits = info.hits.map((t) => t * length)
      const next = info.bpm || bpm
      if (info.bpm) tempo(next)
      offset(phaseOf(hits, next))
      measured({
        ...info,
        hits: hits.map((t) => t + from),
        start: from,
        seconds: length,
        peaks: getPeaks(buffer, 420),
      })
      if (!hits.length) warn('No strong attacks found. Use Tempo or add timeline markers.')
    } catch (e) {
      if (!ctrl.signal.aborted) warn(errorText(e))
    } finally {
      if (!ctrl.signal.aborted) load(false)
    }
  }
  useEffect(
    () => () => {
      controller.current?.abort()
    },
    [from, to],
  )
  function place() {
    try {
      const next = assemble(d, times, bpm, {
        motion,
        style,
        fit,
        sources: result === 'Montage' ? selected : [],
        markers: result === 'Markers only' || marker,
      })
      desk.s.edit(next, result === 'Montage' ? 'Cut to beat' : 'Beat markers')
      const first = next.items[d.items.length]
      if (first) desk.select(first)
      desk.set({ sheet: undefined, showBin: false, showDetails: false })
      p.seek(times[0])
    } catch (e) {
      warn(errorText(e))
    }
  }
  function shift(id: string, dir: number) {
    const k = ids.indexOf(id)
    if (k < 0 || k + dir < 0 || k + dir >= ids.length) return
    const n = ids.slice()
    n.splice(k, 1)
    n.splice(k + dir, 0, id)
    order(n)
  }
  return (
    <Modal cls="ve-montage" width={670} title="Cut to beat" subtitle="Sequence tools" close={close}>
      <div className="ve-strip">
        <Tabs
          label="Rhythm"
          value={mode}
          set={(v) => {
            choose(v)
            if (v === 'Accents' && every > 1) beats(1)
          }}
          options={['Tempo', 'Accents', 'Markers']}
        />
        {!!(state.from || state.to) && (
          <Select
            label="Cut region"
            value={range}
            set={(v) => {
              chooseRange(v)
              load(false)
            }}
            hide
            values={['In / Out', 'Sequence']}
          />
        )}
      </div>
      <div className="ve-audio">
        <svg viewBox="0 0 600 72" preserveAspectRatio="none" role="img" aria-label="Planned cut points">
          {score && (
            <path
              d={score.peaks
                .map(
                  (a, j) =>
                    'M' +
                    round((j * 600) / score.peaks.length, 1) +
                    ' ' +
                    round(36 - 32 * a, 1) +
                    ' v' +
                    round(64 * a, 1),
                )
                .join(' ')}
              fill="none"
              stroke="#5eafa3"
              strokeWidth="1.2"
            />
          )}
          {times.slice(0, -1).map((t, j) => (
            <g key={t}>
              <rect
                x={(600 * (t - from)) / length}
                width={(600 * (times[j + 1] - t)) / length}
                height={72}
                fill={j % 2 ? '#ae9aff0a' : '#ae9aff25'}
              />
              <line
                x1={(600 * (t - from)) / length}
                y1={0}
                x2={(600 * (t - from)) / length}
                y2={72}
                stroke="#b7a4ff"
                strokeWidth={1}
              />
            </g>
          ))}
        </svg>
        <footer>
          <span>{timecode(from, d.fps)}</span>
          <b>
            {shots > limit ? 'More than ' + limit : shots} {shots === 1 ? 'shot' : 'shots'} ·{' '}
            {round(length, 2)} s
          </b>
          <span>{timecode(to, d.fps)}</span>
        </footer>
      </div>
      {mode !== 'Markers' ? (
        <>
          <div className="ve-strip">
            <button className="s-secondary" disabled={!available || busy} onClick={() => void analyze()}>
              {busy ? <LoaderCircle size={14} /> : <AudioLines size={14} />}
              {busy ? 'Listening…' : 'Detect beats'}
            </button>
            <Help>
              {!music.length
                ? 'Add audio or unmute the soundtrack to detect beats.'
                : !available
                  ? 'Mark a range of up to three minutes to detect beats.'
                  : score
                    ? quality + ' · ' + score.hits.length + ' accents'
                    : 'Use the sequence tempo or analyze the audible mix.'}
            </Help>
          </div>
          <div className="ve-tempo">
            <Num label="Tempo" min={20} max={400} step={0.1} unit="bpm" value={bpm} set={tempo} />
            <Select
              label={mode === 'Tempo' ? 'Cut every' : 'At least'}
              values={rates.map(String)}
              value={String(every)}
              format={(v) => v + (v === '1' ? ' beat' : ' beats')}
              set={(v) => beats(Number(v))}
            />
            <Num
              label="Offset"
              value={phase * 1000}
              min={-4000}
              max={4000}
              unit="ms"
              set={(n) => offset(n / 1000)}
            />
          </div>
          {mode === 'Accents' && (
            <Help>
              Detect beats to pick the strongest attacks first. Set the minimum space between cuts above.
            </Help>
          )}
        </>
      ) : (
        <Help>Cut at each existing marker. Add one during playback with M.</Help>
      )}
      <Tabs value={result} set={set} options={['Montage', 'Markers only']} label="Result" />
      {result === 'Montage' && (
        <>
          {assets.length ? (
            <div className="ve-tiles">
              {[...selected, ...assets.filter((s) => !ids.includes(s.id))].map((s, k) => {
                const src = p.thumbs.get(s.id)?.[0]
                const check = ids.includes(s.id)
                return (
                  <div key={s.id} className={cx('ve-source', check && 'active')}>
                    <button
                      aria-label={'Use ' + s.name}
                      aria-pressed={check}
                      onClick={() => order(check ? ids.filter((id) => id !== s.id) : [...ids, s.id])}
                    >
                      {src ? <img src={src} alt="" /> : <Film size={22} />}
                      <span>{check ? k + 1 : <Plus size={13} />}</span>
                      <b title={s.name}>{s.name}</b>
                    </button>
                    <div>
                      <IconButton
                        label={'Earlier ' + s.name}
                        icon={ArrowLeft}
                        run={() => shift(s.id, -1)}
                        disabled={!check || !k}
                        size={13}
                      />
                      <IconButton
                        label={'Later ' + s.name}
                        icon={ArrowRight}
                        run={() => shift(s.id, 1)}
                        disabled={!check || k + 1 >= selected.length}
                        size={13}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <Help>Import images or video into the media bin to create a montage.</Help>
          )}
          <div className="s-grid2">
            <Select
              label="Transition"
              value={style}
              set={effect}
              values={['Cut', 'Dissolve', 'Wipe', 'Iris', 'Slide']}
            />
            <Select
              label="Framing"
              value={fit}
              set={fill}
              values={['cover', 'contain']}
              format={(v) => (v === 'cover' ? 'Fill screen' : 'Fit inside')}
            />
          </div>
          <div className="s-grid2">
            <label>
              <input type="checkbox" checked={motion} onChange={(e) => move(e.target.checked)} /> Alternate
              zooms
            </label>
            <label>
              <input type="checkbox" checked={marker} onChange={(e) => mark(e.target.checked)} /> Add markers
            </label>
          </div>
          <Help>
            Cycles through the chosen files on a new editable picture track. Short movies slow down to fill
            the shot. The current soundtrack stays in place.
          </Help>
        </>
      )}
      {shots > limit && (
        <Help>Choose a shorter range or increase the beat spacing for up to {limit} shots.</Help>
      )}
      {warning && <p role="alert">{warning}</p>}
      <button className="s-action" onClick={place} disabled={!enabled || busy}>
        {result === 'Montage' ? (
          <>
            <Film size={15} /> Create montage
          </>
        ) : (
          <>
            <Flag size={15} /> Add beat markers
          </>
        )}
      </button>
    </Modal>
  )
}
