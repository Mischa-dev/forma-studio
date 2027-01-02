import { AddTo } from '../suite/AddTo'
import { useEffect, useState } from 'react'
import { useFramePack } from '../suite/FramePack'
import { frameScale } from '../suite/framing'
import { monitorTime } from './timeline'
import { projects } from '../suite/links'
import { Download, HardDrive, ArrowUpRight, Music, Clapperboard, Image, PanelsTopLeft } from 'lucide-react'
import { type DeskProps } from './TimelineView'
import { type Workspace, clamp, getTime, timecode, sizeText, errorText } from '../suite/model'
import { canvas, draw, download, mini, encode, safeFilename } from '../suite/media'
import { Help, Slider, Num, Select, Tabs } from '../suite/widgets'
import { passOn } from '../suite/ImageOutput'
import { masterWav } from '../mastering'
import { subtitles, formats as textFormats, mime, type TextFormat } from './timedText'
import { mix, audioInRange } from './mix'
import type { Compression, OutputConfig } from './encode'
import { chooseFile, clearExports, inMemory } from './exportFile'

import { type Framing, fits, innerSize, putInFrame } from './framing'
import {
  type Destination,
  type Place,
  destinations,
  gifLimit,
  gifRates,
  gifSizes,
  places,
  recipe,
} from './destinations'

const formats = ['MP4', 'WebM', 'GIF', 'WAV', 'Frame', 'SRT'] as const
const resolutions = ['Source', '2160p', '1080p', '720p', '540p', '360p'] as const
type Size = { width: number; height: number; fps: number; mbps: number }
const mp4Kinds = async (size: Size) => (await import('./encode')).mp4Choices(size)
const canMakeMp4 = async (size: Size) => (await mp4Kinds(size)).includes('H.264')
const compressions: Compression[] = ['H.264', 'HEVC', 'AV1']
// The same picture needs fewer bits with the newer kinds.
const share = { 'H.264': 1, HEVC: 0.6, AV1: 0.5 }
const about = {
  'H.264': 'Plays almost everywhere',
  HEVC: 'About 40% smaller, for Apple devices and newer TVs',
  AV1: 'About half the size, for the web and newer devices',
}
export default function VideoOutput({ desk, send = false }: { send?: boolean } & DeskProps) {
  const { w, player: p, d } = desk
  const [format, choose] = useState<(typeof formats)[number]>('MP4')
  const [subFormat, chooseText] = useState<TextFormat>('SRT')
  const [resolution, scale] = useState<(typeof resolutions)[number]>('Source'),
    [rate, fps] = useState(d.fps)
  const [mbps, setQuality] = useState(Math.max(4, Math.round((d.width * d.height * d.fps) / 6e6)))
  const [codec, compress] = useState<Compression>('H.264'),
    [able, offer] = useState<Compression[]>()
  const [audio, sound] = useState(true),
    [bits, precision] = useState('24')
  const [range, setRange] = useState<'Entire movie' | 'In to out'>(
    p.snapshot().to || p.snapshot().from ? 'In to out' : 'Entire movie',
  )
  const [error, warn] = useState('')
  const [place, aim] = useState<Place | 'Custom'>(() =>
      // A phone-shaped movie is almost always for a phone app.
      Math.abs(d.width / d.height / (9 / 16) - 1) < 0.01 ? 'TikTok' : 'Custom',
    ),
    [frame, reframe] = useState<Framing>({ fit: 'Blurred edges', focus: 0.5 })
  const [gifSize, resizeGif] = useState<(typeof gifSizes)[number]>('480'),
    [gifRate, paceGif] = useState<(typeof gifRates)[number]>('10')
  const social = send || place === 'Custom' ? undefined : recipe(d, place)
  const app = place === 'Custom' ? undefined : (destinations[place] as Omit<Destination, 'name'>)
  const [start, stop] = p.range
  const [a, b] = range === 'Entire movie' ? [0, getTime(d)] : [start, stop]
  const hasSound = audioInRange(d, a, b).length > 0
  function dimensions(res: string) {
    const k = res === 'Source' ? 1 : parseInt(res, 10) / Math.min(d.width, d.height)
    return {
      width: Math.max(2, Math.round((d.width * k) / 2) * 2),
      height: Math.max(2, Math.round((d.height * k) / 2) * 2),
    }
  }
  const { width, height } = dimensions(resolution)
  const movie = !!social || format === 'MP4' || format === 'WebM'
  const gif = !social && format === 'GIF'
  useEffect(() => {
    if (social || format !== 'MP4') return
    let live = true
    mp4Kinds({ width, height, fps: rate, mbps })
      .then((list) => live && offer(list))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [!social, format, width, height, rate, mbps])
  const gifFrame = {
    width: Math.min(d.width, +gifSize),
    height: Math.max(1, Math.round((Math.min(d.width, +gifSize) * d.height) / d.width)),
  }
  const size = movie
    ? (((social?.mbps ?? mbps) * 1e6) / 8 + (hasSound && (audio || social) ? 24000 : 0)) * (b - a)
    : format === 'WAV'
      ? (48000 * (b - a) * 2 * Number(bits)) / 8
      : 0
  const name = safeFilename(d.name + (social ? ' · ' + place : ''))
  const at = monitorTime(desk.time, getTime(d))
  const isEmpty = getTime(d) <= 0
  useEffect(() => void clearExports().catch(() => {}), [])
  async function process(out: 'download' | 'shelf' | 'sound' | 'photo' | 'board' | 'score', into?: string) {
    const target: Workspace | undefined =
      out === 'photo' || out === 'board' ? out : out === 'score' || out === 'sound' ? 'studio' : undefined
    const type =
      out === 'score'
        ? 'MP4'
        : out === 'photo' || out === 'board'
          ? 'Frame'
          : out === 'sound'
            ? 'WAV'
            : social
              ? (await canMakeMp4(social)) || !app!.webm
                ? 'MP4'
                : 'WebM'
              : format
    warn('')
    let chosen: FileSystemFileHandle | undefined
    if (movie && out === 'download' && size > inMemory) {
      try {
        chosen = await chooseFile(
          name + '.' + type.toLowerCase(),
          type === 'MP4' ? 'video/mp4' : 'video/webm',
        )
      } catch {
        return
      }
    }
    const ctrl = new AbortController()
    w.abort = ctrl
    const ok = await w.s.task('Preparing ' + type + '…', async () => {
      try {
        let file: Blob | undefined, filename: string, thumb: string | undefined
        if (type === 'WAV') {
          w.s.setBusy('Mixing 48 kHz stereo…')
          const buffer = await mix(w.media, d, a, b - a, ctrl.signal)
          file = await masterWav(buffer, { bits: Number(bits) as 16 | 24 | 32 })
          filename = name + '.wav'
        } else if (type === 'Frame') {
          const c = await (await import('./encode')).still(w.media, d, at)
          file = await encode(c)
          thumb = mini(c, c.width, c.height)
          filename = name + ' ' + timecode(at, d.fps).replaceAll(':', '-') + '.png'
        } else if (type === 'SRT') {
          const srt = subtitles(d, subFormat)
          if (!srt) throw Error('Add captions to export a subtitle file.')
          file = new Blob([srt], { type: mime[subFormat] })
          filename = name + '.' + subFormat.toLowerCase()
        } else if (type === 'GIF') {
          const { encodeGif } = await import('./gif')
          const result = await encodeGif(
            w.media,
            d,
            { ...gifFrame, fps: +gifRate, from: a, to: b },
            ctrl.signal,
            (percent, text) => w.s.setBusy(Math.floor(percent * 100) + '%  ·  ' + text),
          )
          file = result.blob
          thumb = result.thumb
          filename = name + '.gif'
        } else {
          const proxy = out === 'score'
          const cfg: OutputConfig = {
            ...dimensions(proxy ? '540p' : resolution),
            audio: audio && hasSound,
            format: type,
            ...(type === 'MP4' && !proxy && !social ? { codec } : {}),
            mbps: proxy ? 3 : mbps,
            fps: proxy ? Math.min(30, d.fps) : rate,
            from: a,
            to: b,
            ...(social && {
              width: social.width,
              height: social.height,
              fps: social.fps,
              mbps: social.mbps,
              audio: hasSound,
              frame: social.reshape ? frame : { fit: 'Fill', focus: 0.5 },
            }),
          }
          if (out !== 'download' && ((cfg.mbps * 1e6) / 8) * (b - a) > 2 ** 31)
            throw Error('The media shelf holds movies up to 2 GB. Export this one instead.')
          const { encodeMovie } = await import('./encode')
          const result = await encodeMovie(
            w.media,
            d,
            cfg,
            ctrl.signal,
            (percent, text) => w.s.setBusy(Math.floor(percent * 100) + '%  ·  ' + text),
            out === 'download' ? chosen || 'download' : undefined,
          )
          file = result.blob
          thumb = result.thumb
          filename = name + (proxy ? ' · Reference' : '') + '.' + type.toLowerCase()
        }
        // A movie saved straight to a chosen file is already finished.
        if (!file) return true
        ctrl.signal.throwIfAborted()
        if (out === 'download') download(file, filename)
        else {
          let sourceVideo
          if (out === 'score' && a === 0 && b === getTime(d)) {
            if (w.s.dirty) await w.s.flush()
            if (w.s.revision > 0 && w.d === d) {
              const row = (await projects()).find((r) => r.id === w.s.id)
              if (row && w.d === d) sourceVideo = { id: row.id, version: row.version }
            }
          }
          await passOn(
            w,
            file,
            filename,
            thumb,
            target,
            d.bpm,
            out === 'score' || out === 'sound'
              ? {
                  sourceVideo,
                  fps: d.fps,
                  cues: d.markers
                    .filter((m) => m.at >= a && m.at < b)
                    .map((m) => ({ name: m.name, color: m.color, at: m.at - a })),
                  seconds: b - a,
                }
              : undefined,
            false,
            into,
          )
        }
        return true
      } catch (e) {
        warn(ctrl.signal.aborted ? 'Export cancelled.' : errorText(e))
        return false
      } finally {
        w.abort = undefined
      }
    })
    if (ok) {
      w.close()
      w.s.tell(out === 'shelf' ? 'Added to the media shelf' : 'Rendered ' + type)
    }
  }
  const pack = useFramePack(w)
  if (pack.view) return pack.view
  if (isEmpty) return <Help>Add a clip to the timeline to export a movie.</Help>
  function preview(source?: HTMLCanvasElement) {
    if (!social || !source) return source?.toDataURL('image/webp', 0.75)
    const h = 360,
      w = Math.round((h * social.width) / social.height)
    const fit = social.reshape ? frame : { fit: 'Fill' as const, focus: 0.5 }
    const size = innerSize(d, w, h, fit.fit),
      movie = canvas(size.w, size.h),
      out = canvas(w, h)
    draw(movie).drawImage(source, 0, 0, size.w, size.h)
    putInFrame(out, movie, fit)
    return out.toDataURL('image/webp', 0.8)
  }
  const clipRange = (
    <>
      {(start > 0 || stop < getTime(d)) && (
        <Tabs options={['Entire movie', 'In to out']} value={range} set={setRange} label="Export range" />
      )}
      <div className="vo-line">
        <span>
          {timecode(a, d.fps)} — {timecode(b, d.fps)}
        </span>
        <span>{timecode(b - a, d.fps)}</span>
      </div>
    </>
  )
  return (
    <>
      <div className="s-preview">
        <img src={preview(p.canvas)} alt="Sequence preview" />
      </div>
      {send ? (
        <>
          {clipRange}
          <Help>Save a local copy on the media shelf and open it in another workspace.</Help>
          <button className="s-action" onClick={() => process('score')}>
            <Clapperboard size={16} /> Score this movie in Music <ArrowUpRight size={14} />
          </button>
          <button className="s-secondary" disabled={!hasSound} onClick={() => process('sound')}>
            <Music size={16} /> Open soundtrack in Music
          </button>
          <div className="s-grid2">
            <button className="s-secondary" onClick={() => process('photo')}>
              <Image size={15} /> Frame to Photo
            </button>
            <button className="s-secondary" onClick={() => process('board')}>
              <PanelsTopLeft size={15} /> Frame to Boards
            </button>
          </div>
          <Help>
            Scoring uses a 540p MP4 reference at the sequence tempo. Sending an entire saved movie also links
            the original for later updates. Still frames use the playhead position at full resolution.
          </Help>
          <AddTo apps={['photo', 'board']} add={(app, id) => process(app as 'photo' | 'board', id)} />
        </>
      ) : (
        <>
          <div className="vo-places" role="group" aria-label="Where it is going">
            {([...places, 'Custom'] as const).map((v) => (
              <button key={v} className="s-chip" aria-pressed={v === place} onClick={() => aim(v)}>
                {v}
              </button>
            ))}
            <button
              className="s-chip"
              aria-label="Animated GIF"
              aria-pressed={gif}
              onClick={() => {
                aim('Custom')
                choose('GIF')
              }}
            >
              GIF
            </button>
          </div>
          {social && app && (
            <>
              {clipRange}
              {social.reshape && (
                <>
                  <Tabs
                    label="Fit"
                    value={frame.fit}
                    options={fits}
                    set={(fit) => reframe({ ...frame, fit })}
                  />
                  {frame.fit === 'Fill' && (
                    <Slider
                      label={
                        d.width / d.height > social.width / social.height
                          ? 'Keep left or right'
                          : 'Keep top or bottom'
                      }
                      min={0}
                      max={100}
                      reset={50}
                      unit="%"
                      value={frame.focus * 100}
                      set={(n) => reframe({ ...frame, focus: n / 100 })}
                    />
                  )}
                </>
              )}
              <Help>
                {app.note} {social.width} × {social.height}, {social.fps} fps, {social.mbps} Mbps.
              </Help>
              {app.longest && b - a > app.longest[0] && (
                <p role="status" className="vo-warning">
                  This is {timecode(b - a, d.fps, false)} long and {place} takes up to {app.longest[1]}. Set a
                  shorter in and out first.
                </p>
              )}
            </>
          )}
          {!social && <Tabs value={format} options={formats} set={choose} label="Format" />}
          {gif && (
            <>
              <div className="s-grid2">
                <Select
                  label="GIF width"
                  value={gifSize}
                  values={gifSizes}
                  set={resizeGif}
                  format={(v) => v + ' px'}
                />
                <Select
                  label="GIF motion"
                  value={gifRate}
                  values={gifRates}
                  set={paceGif}
                  format={(v) =>
                    ({ 10: 'Small file', 20: 'Smooth', 25: 'Smoothest' })[v] + ' · ' + v + ' fps'
                  }
                />
              </div>
              <Help>
                Loops forever, without sound, up to {gifLimit} seconds. GIFs hold few colors and grow quickly,
                so a few seconds works best.
              </Help>
            </>
          )}
          {!social && format !== 'Frame' && format !== 'SRT' && clipRange}
          {movie && !social && (
            <>
              <Select
                label="Frame size"
                value={resolution}
                set={scale}
                values={resolutions}
                format={(res) => {
                  const n = dimensions(res)
                  return res + ' · ' + n.width + ' × ' + n.height
                }}
              />
              <div className="s-grid2">
                <Num
                  label="Frame rate"
                  value={rate}
                  min={1}
                  max={120}
                  step={1}
                  unit="fps"
                  set={(v) => fps(Math.round(v))}
                />
                <label className="vo-checkbox">
                  <input
                    type="checkbox"
                    checked={audio && hasSound}
                    onChange={(e) => sound(e.target.checked)}
                    disabled={!hasSound}
                  />{' '}
                  Include audio
                </label>
              </div>
              {format === 'MP4' && (
                <>
                  <Select
                    label="Compression"
                    value={codec}
                    values={compressions}
                    set={(next) => {
                      setQuality(clamp(Math.round((mbps / share[codec]) * share[next]), 1, 100))
                      compress(next)
                    }}
                    format={(v) => v + ' · ' + about[v]}
                  />
                  {able && !able.includes(codec) && (
                    <p role="status" className="vo-warning">
                      This browser can’t make {codec} on this computer.{' '}
                      {able.length ? 'It can make ' + able.join(' or ') + '.' : 'WebM works here instead.'}
                      {codec === 'HEVC' &&
                        ' HEVC needs a graphics chip that can write it, and Chrome, Edge or Safari.'}
                    </p>
                  )}
                </>
              )}
              <Slider
                label="Video bitrate"
                min={1}
                max={100}
                value={mbps}
                unit="Mbps"
                set={setQuality}
                reset={10}
              />
              <Help>
                {format === 'MP4' ? codec + ' · AAC' : 'VP9 or VP8 · Opus'} · {width} × {height}. Encoding runs
                in this browser. Keep this tab open.
                {size > inMemory && ' Large movies are written to disk as they render.'}
              </Help>
            </>
          )}
          {!social && format === 'WAV' && (
            <Select
              label="Stereo · 48 kHz"
              values={['16', '24', '32']}
              value={bits}
              set={precision}
              format={(v) => v + (v === '32' ? ' bit float' : ' bit PCM')}
            />
          )}
          {!social && format === 'Frame' && (
            <Help>
              PNG still at {timecode(at, d.fps)} · {d.width} × {d.height} pixels.
            </Help>
          )}
          {!social && format === 'SRT' && (
            <>
              <Select
                label="Caption file"
                values={textFormats}
                value={subFormat}
                set={chooseText}
                format={(v) =>
                  ({
                    SRT: 'SubRip · SRT',
                    VTT: 'WebVTT · VTT',
                    LRC: 'Synced lyrics · LRC',
                    TXT: 'Plain text · TXT',
                  })[v]
                }
              />
              <Help>Export visible captions. WebVTT and LRC include word timing when available.</Help>
            </>
          )}
          {!!size && (
            <div className="vo-line">
              <span>Estimated size</span>
              <strong>{sizeText(size)}</strong>
            </div>
          )}
          <div className="s-strip">
            {(social || format !== 'SRT') && (
              <button
                className="s-secondary"
                onClick={() => process('shelf')}
                disabled={!social && format === 'WAV' && !hasSound}
              >
                <HardDrive size={15} /> Add to shelf
              </button>
            )}
            <button
              className="s-action grow"
              onClick={() => process('download')}
              disabled={!social && format === 'WAV' && !hasSound}
            >
              <Download size={16} />
              {social ? 'Export for ' + place : 'Export ' + (format === 'SRT' ? subFormat : format)}
            </button>
          </div>
          {pack.button(
            name + ' ' + timecode(at, d.fps).replaceAll(':', '-'),
            'Frame ' + timecode(at, d.fps),
            async () => {
              p.pause()
              return (await import('./encode')).still(w.media, d, at, frameScale(d.width, d.height))
            },
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  )
}
