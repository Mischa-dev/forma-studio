import { PrintSetup, pressNames, usualPrint } from '../photo/print/Setup'
import { paper } from './paper'
import { useState, useEffect, useRef } from 'react'
import { StickerOutput } from '../photo/Sticker'
import { useFramePack } from './FramePack'
import { frameScale } from './framing'
import {
  Sticker,
  ArrowUpRight,
  ArrowDownToLine,
  HardDrive,
  Maximize2,
  Link,
  Unlink,
  Image,
  Clapperboard,
  PanelsTopLeft,
  Copy,
} from 'lucide-react'
import { type WorkProps, type Workbench } from './workbench'
import { type PrintColors, type Workspace, clamp } from './model'
import { canvas, draw, encode, mini, safeFilename, download } from './media'
import { resizeDoc } from './geometry'
import { linkTo } from './projectFolders'
import { AddTo } from './AddTo'
import { sendTo, toShelf } from './storage'
import { Help, IconButton, Slider, Color, Num, Tabs, Select } from './widgets'

export async function passOn(
  w: Workbench,
  file: Blob,
  name: string,
  thumb?: string,
  app?: Workspace,
  bpm?: number,
  extra?: Partial<import('./storage').Handoff>,
  /** The file shows this whole project, so it can follow it from now on. */
  whole = false,
  /** A project in that workspace to add it to, instead of starting a new one. */
  into?: string,
) {
  const stored = await toShelf(file, name, w.d.kind, bpm, thumb)
  if (app) {
    if (w.s.dirty || !w.s.revision) await w.s.flush()
    if (whole) extra = { ...extra, links: await linkTo(w.s.id, 'image') }
    w.tools?.beforeLeave?.()
    // Location changes must occur after the export has left its busy state.
    window.setTimeout(
      () =>
        void sendTo(app, { name: name.replace(/\.[^.]+$/, ''), files: [stored.id], bpm, ...extra }, into).catch(
          (e) => w.s.tell(e.message),
        ),
      0,
    )
  } else w.s.tell('Added “' + name + '” to the media shelf')
}
type StillProps = WorkProps & {
  render?: (scale: number, bg?: string) => Promise<HTMLCanvasElement>
  width?: number
  height?: number
  name?: string
  send?: boolean
}
export function ImageOutput({
  w,
  render,
  width = w.d.width,
  height = w.d.height,
  name = w.d.name,
  send = false,
}: StillProps) {
  const d = w.d
  const [format, choose] = useState('PNG'),
    [quality, adjust] = useState(94),
    [scale, zoom] = useState(1),
    [matte, color] = useState('#ffffff'),
    [omitCanvas, setOmitCanvas] = useState(false)
  const canOmitCanvas =
    d.kind === 'photo' && !render && !send && d.background !== 'transparent' && (format === 'PNG' || format === 'WebP')
  const withoutCanvas = canOmitCanvas && omitCanvas
  const [preview, display] = useState(''),
    [error, warn] = useState('')
  const [bytes, size] = useState(0)
  // Only pictures from a project with more colors have a choice here.
  const [fine, refine] = useState(true),
    [safe, tame] = useState(false)
  const [press, setPress] = useState<PrintColors>(d.print || usualPrint),
    [sheet, asFile] = useState<'PDF' | 'TIFF'>('PDF'),
    [dpi, density] = useState(300)
  const print = format === 'Print'
  const psd = format === 'PSD',
    svg = format === 'SVG'
  const [outline, shape] = useState(true)
  const [editable, keep] = useState(true)
  const [summary, inspect] = useState<Awaited<ReturnType<typeof import('../photo/psd').psdSummary>>>()
  useEffect(() => {
    let alive = true
    if (psd)
      void Promise.all([import('../photo/psd'), w.media.ready(d)])
        .then(([m]) => m.psdSummary(d, w.paint))
        .then((found) => {
          if (alive) inspect(found)
        })
        .catch(() => {})
    return () => {
      alive = false
    }
  }, [psd, d])
  const ext = format.toLowerCase().replace('jpeg', 'jpg')
  const mime = print ? 'image/png' : 'image/' + format.toLowerCase()
  const targetW = Math.max(1, Math.round(width * scale)),
    targetH = Math.max(1, Math.round(height * scale))
  const fits = targetW <= 16384 && targetH <= 16384 && targetW * targetH <= 64 * 1024 * 1024
  const output = async (k: number) => {
    if (render) return render(k, format === 'JPEG' ? matte : undefined)
    await w.media.ready(d)
    const c = w.paint.render(d, {
      width: Math.max(1, d.width * k),
      height: Math.max(1, d.height * k),
      background: withoutCanvas ? 'transparent' : undefined,
    })
    if (format === 'JPEG') {
      const ctx = draw(c)
      ctx.save()
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = matte
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.restore()
    }
    return suited(c)
  }
  /** The colors chosen for the file, when the project keeps more than that. */
  function suited(c: HTMLCanvasElement) {
    const { deep, space } = paper()
    if (!deep || print || (!safe && (fine || format !== 'PNG'))) return c
    const out = canvas(c.width, c.height),
      settings = {
        colorSpace: safe ? 'srgb' : space,
        colorType: fine && format === 'PNG' ? 'float16' : 'unorm8',
      } as CanvasRenderingContext2DSettings
    out.getContext('2d', settings)!.drawImage(c, 0, 0)
    return out
  }
  useEffect(() => {
    let alive = true
    output(Math.min(1, 440 / Math.max(width, height)))
      .then(async (c) => {
        if (print) {
          const { loadPress, proof, proofTable } = await import('../photo/print/print')
          const { profile } = await loadPress(press.profile)
          c = proof(c, proofTable(profile, press, paper().space, false))
        }
        if (!alive) return
        display(c.toDataURL())
        warn('')
      })
      .catch((e) => alive && warn(e.message))
    return () => {
      alive = false
    }
  }, [format, matte, withoutCanvas, fine, safe, print && press])
  async function save(target: 'download' | 'shelf' | 'copy' | Workspace, into?: string) {
    await w.s.task('Rendering ' + (print ? sheet : format) + '…', async () => {
      if (print) {
        const { loadPress, inks } = await import('../photo/print/print')
        const { writePdf, writeTiff } = await import('../photo/print/files')
        const { bytes: icc, profile } = await loadPress(press.profile)
        const c = await output(scale)
        const file = {
          inks: await inks(c, profile, press),
          width: c.width,
          height: c.height,
          dpi,
          profile: icc,
          profileName: profile.name,
        }
        download(
          await (sheet === 'PDF' ? writePdf : writeTiff)(file),
          safeFilename(name) + (sheet === 'PDF' ? '.pdf' : '.tif'),
        )
        if (JSON.stringify(press) !== JSON.stringify(d.print)) w.s.update({ print: press }, 'Print colors')
        w.s.tell('Saved for print on ' + pressNames[press.profile])
        w.close()
        return
      }
      if (svg) {
        const { writeSvg } = await import('../vector/writeSvg')
        const { blob, embedded, outlined, kept } = await writeSvg(d, w.paint, outline)
        download(blob, safeFilename(name) + '.svg')
        w.s.tell(
          [
            'SVG saved',
            outlined ? outlined + ' type layers outlined' : '',
            kept ? kept + ' vector layers' : '',
            embedded ? embedded + ' embedded images' : '',
          ]
            .filter(Boolean)
            .join(' · '),
        )
        w.close()
        return
      }
      const c = psd ? undefined : await output(scale),
        notes: string[] = []
      const blob = c
        ? await encode(c, mime, quality / 100)
        : await (await import('../photo/psd')).writeLayers(d, w.paint, editable, notes)
      if (!psd && blob.type !== mime) throw Error('This browser does not support that format. Choose PNG.')
      const filename = safeFilename(name) + '.' + ext
      size(blob.size)
      if (target === 'download') {
        download(blob, filename)
        if (psd && editable && summary?.merged.length)
          notes.push('Merged for Photoshop: ' + summary.merged.join(', ') + '. The separate layers are in a hidden group.')
        if (notes.length) w.s.tell('PSD saved · ' + [...new Set(notes)].join(' '))
      } else if (target === 'copy') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
        w.s.tell('Image copied')
      } else if (c)
        await passOn(
          w,
          blob,
          filename,
          mini(c, c.width, c.height),
          target === 'shelf' ? undefined : target,
          undefined,
          undefined,
          // Updates are drawn up to this size, so a larger picture stays as it was sent.
          !render && format === 'PNG' && Math.max(c.width, c.height) <= 4096 && !w.outer,
          into,
        )
      w.close()
    })
  }
  const pack = useFramePack(w)
  const [sticker, cutout] = useState(false)
  const launcher = useRef<HTMLButtonElement>(null)
  if (pack.view) return pack.view
  if (sticker)
    return (
      <StickerOutput
        w={w}
        back={() => {
          cutout(false)
          requestAnimationFrame(() => launcher.current?.focus())
        }}
      />
    )
  const targets = (
    [
      ['photo', 'Open in Photo', Image],
      ['video', 'Use in Video', Clapperboard],
      ['board', 'Pin to Boards', PanelsTopLeft],
    ] as const
  ).filter(([id]) => id !== d.kind)
  return (
    <>
      {preview && (
        <div className="s-preview checker">
          <img alt="Export preview" src={preview} />
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {send ? (
        <>
          <Help>
            Save a copy to this device’s media shelf. Sending it to another editor opens a new project, or add it to one you already have.
          </Help>
          <button className="s-action" onClick={() => save('shelf')}>
            <HardDrive size={16} /> Add PNG to media shelf
          </button>
          {targets.map(([id, label, Icon]) => (
            <button key={id} className="s-secondary" onClick={() => save(id)}>
              <Icon size={16} />
              {label}
              <ArrowUpRight size={14} />
            </button>
          ))}
          <AddTo apps={targets.map(([id]) => id)} add={save} />
        </>
      ) : (
        <>
          <Tabs
            label="Format"
            options={d.kind === 'photo' ? ['PNG', 'JPEG', 'WebP', 'PSD', 'SVG', ...(render ? [] : ['Print'])] : ['PNG', 'JPEG', 'WebP']}
            value={format}
            set={(v) => {
              choose(v)
              if (v === 'PSD' || v === 'SVG') zoom(1)
            }}
          />
          {!psd && !svg && (
            <div className="s-grid2">
              <Num label="Scale" unit="%" value={scale * 100} min={1} max={800} set={(n) => zoom(n / 100)} />
              <span className="s-meta">
                {targetW} × {targetH} px
              </span>
            </div>
          )}
          {canOmitCanvas && (
            <>
              <label className="s-strip">
                <input type="checkbox" checked={omitCanvas} onChange={(e) => setOmitCanvas(e.target.checked)} />
                Transparent background
              </label>
              <Help>Leave out the canvas color for this file. All visible layers stay in place.</Help>
            </>
          )}
          {print && (
            <>
              <PrintSetup value={press} set={setPress} />
              <div className="s-grid2">
                <Select
                  label="File"
                  value={sheet}
                  values={['PDF', 'TIFF'] as const}
                  set={asFile}
                />
                <Num
                  label="Resolution"
                  unit="dpi"
                  value={dpi}
                  min={36}
                  max={2400}
                  set={(n) => density(Math.round(n))}
                />
              </div>
              <Help>
                Prints at {((targetW / dpi) * 25.4).toFixed(0)} × {((targetH / dpi) * 25.4).toFixed(0)} mm (
                {(targetW / dpi).toFixed(1)} × {(targetH / dpi).toFixed(1)} in). The file uses cyan, magenta,
                yellow and black ink and flattens all layers. The preview shows the print colors. Vivid blues,
                greens and reds look duller in ink.
              </Help>
            </>
          )}
          {!psd && !svg && !print && (d.depth || d.gamut) && (
            <>
              {format === 'PNG' && (
                <label className="s-strip">
                  <input type="checkbox" checked={fine} onChange={(e) => refine(e.target.checked)} />
                  Keep 16 bits a color
                </label>
              )}
              {d.gamut && (
                <label className="s-strip">
                  <input type="checkbox" checked={safe} onChange={(e) => tame(e.target.checked)} />
                  Convert to sRGB for older apps and sites
                </label>
              )}
            </>
          )}
          {format === 'JPEG' && <Color label="Transparency matte" value={matte} set={color} />}
          {format !== 'PNG' && !psd && !svg && !print && (
            <Slider label="Quality" unit="%" min={1} max={100} reset={94} value={quality} set={adjust} />
          )}
          {svg && (
            <>
              <label className="s-strip">
                <input type="checkbox" checked={outline} onChange={(e) => shape(e.target.checked)} />
                Convert text to paths
              </label>
              <Help>
                {outline
                  ? 'Built-in Latin letters become outlines. Other fonts use pixels.'
                  : 'Editable text needs the same fonts on the receiving device.'}{' '}
                Shapes and gradients stay editable. Photos, masks and effects use embedded PNGs. Adjustments
                and blends merge the layers below them.
              </Help>
            </>
          )}
          {psd && (
            <>
              <label className="s-strip">
                <input type="checkbox" checked={editable} onChange={(e) => keep(e.target.checked)} />
                Keep adjustments, type, masks, effects and smart objects editable
              </label>
              {editable && summary && (
                <div className="s-meta">
                  {summary.type} text {summary.type === 1 ? 'layer' : 'layers'} · {summary.masks}{' '}
                  {summary.masks === 1 ? 'mask' : 'masks'}
                  {summary.adjusts
                    ? ' · ' + summary.adjusts + (summary.adjusts === 1 ? ' adjustment' : ' adjustments')
                    : ''}
                  {summary.effects
                    ? ' · ' + summary.effects + (summary.effects === 1 ? ' layer' : ' layers') + ' with effects'
                    : ''}
                  {summary.smart
                    ? ' · ' + summary.smart + (summary.smart === 1 ? ' smart object' : ' smart objects')
                    : ''}
                </div>
              )}
              {editable && summary && !!summary.notes.length && (
                <p role="status" className="s-help">
                  <b>{summary.notes.join(' ')}</b> Save a Forma project too, or make the picture smaller first.
                </p>
              )}
              {editable && summary && !!summary.merged.length && (
                <p role="status" className="s-help">
                  <b>Photoshop has no match for {summary.merged.join(', ')}.</b> The file gets a merged picture of
                  that and everything below it. Your separate layers stay in the file too, in a hidden group.
                </p>
              )}
              {editable && summary && !!summary.omitted.length && (
                <p className="s-help">Left out, because they are hidden and Photoshop has no match: {summary.omitted.join(', ')}.</p>
              )}
              {editable && summary && !!summary.baked && (
                <p className="s-help">
                  {summary.baked === 1 ? 'One layer has' : summary.baked + ' layers have'} color settings that become part
                  of {summary.baked === 1 ? 'its' : 'their'} pixels.
                </p>
              )}
              <Help>
                {!editable ? 'Visible adjustments merge with the layers below them. ' : ''}
                {editable
                  ? 'Simple color settings become Curves or a Channel Mixer, which you can change in Photoshop. Others become a Color Lookup, which you can mask, fade or turn off. Shapes, complex type and warped smart objects become pixels. Photoshop draws effects its own way, so they can look slightly different there. The same fonts are needed for text editing.'
                  : 'Each layer exports as pixels, including its type and mask.'}{' '}
                Save a Forma project to keep all controls.
              </Help>
            </>
          )}
          {!fits && <p role="alert">Reduce the size below 16,384 px per side and 64 megapixels.</p>}
          <div className="s-strip">
            {format === 'PNG' && typeof ClipboardItem !== 'undefined' && (
              <IconButton
                cls="s-secondary"
                icon={Copy}
                disabled={!fits}
                label="Copy PNG"
                run={() => save('copy')}
              />
            )}
            {!psd && !svg && !print && (
              <button className="s-secondary" disabled={!fits} onClick={() => save('shelf')}>
                <HardDrive size={16} /> Add to shelf
              </button>
            )}
            <button className="s-action grow" disabled={!fits} onClick={() => save('download')}>
              <ArrowDownToLine size={16} /> Export {print ? sheet : format}
            </button>
          </div>
          {d.kind === 'photo' && !render && (
            <button className="s-secondary" ref={launcher} onClick={() => cutout(true)}>
              <Sticker size={16} /> Sticker PNG
            </button>
          )}
          {d.kind === 'photo' &&
            !render &&
            pack.button(name, 'Artwork', async () => {
              await w.media.ready(d)
              const k = frameScale(d.width, d.height)
              return w.paint.render(d, { width: Math.max(1, d.width * k), height: Math.max(1, d.height * k) })
            })}
        </>
      )}
    </>
  )
}
export const photoPresets = [
  ['Album cover', 3000, 3000],
  ['Square', 1080, 1080],
  ['Poster', 1080, 1350],
  ['Story', 1080, 1920],
  ['HD cover', 1920, 1080],
  ['A4 · 300 DPI', 2480, 3508],
  ['4K landscape', 3840, 2160],
] as const
export const moviePresets = [
  ['1080p', 1920, 1080],
  ['Vertical', 1080, 1920],
  ['Square', 1080, 1080],
  ['720p', 1280, 720],
  ['Ultra HD', 3840, 2160],
  ['Cinema', 1920, 804],
  ['Portrait', 1080, 1350],
] as const
export function Dimensions({
  width,
  height,
  set,
  video = false,
  initialLock = false,
}: {
  width: number
  height: number
  set: (x: number, y: number) => void
  video?: boolean
  initialLock?: boolean
}) {
  const [ratio, lock] = useState(initialLock)
  return (
    <>
      <div className="s-looks">
        {(video ? moviePresets : photoPresets).map(([name, x, y]) => (
          <button
            key={name}
            className="s-chip"
            aria-pressed={width === x && height === y}
            type="button"
            onClick={() => set(x, y)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="s-linked">
        <Num
          label="Width"
          value={width}
          unit="px"
          min={1}
          max={16384}
          set={(x) => set(Math.round(x), ratio ? clamp(Math.round((x / width) * height), 1, 16384) : height)}
        />
        <IconButton
          icon={ratio ? Link : Unlink}
          active={ratio}
          label="Lock aspect ratio"
          run={() => lock(!ratio)}
        />
        <Num
          label="Height"
          value={height}
          unit="px"
          min={1}
          max={16384}
          set={(y) => set(ratio ? clamp(Math.round((y / height) * width), 1, 16384) : width, Math.round(y))}
        />
      </div>
    </>
  )
}
export function Resize({ w }: WorkProps) {
  const { d } = w
  const [[width, height], size] = useState([d.width, d.height])
  const [how, change] = useState<'scale' | 'canvas' | 'contain' | 'cover'>(
    // Nothing looks squashed unless someone asks for it.
    'contain',
  )
  const [anchor, move] = useState(4)
  const [fps, rate] = useState(d.fps)
  const [warning, warn] = useState('')
  return (
    <>
      <Dimensions
        width={width}
        height={height}
        set={(x, y) => size([x, y])}
        video={d.kind === 'video'}
        initialLock={d.kind === 'photo'}
      />
      {d.kind === 'video' && (
        <Num label="Frames per second" value={fps} min={1} max={120} set={(v) => rate(Math.round(v))} />
      )}
      <Select
        label="Resize method"
        value={how}
        set={change}
        values={['contain', 'cover', 'canvas', 'scale'] as const}
        format={(t) =>
          ({ scale: 'Stretch to fit', canvas: 'Canvas only', contain: 'Fit everything in', cover: 'Fill the frame' })[t]
        }
      />
      {how !== 'scale' && (
        <div className="s-property">
          <span>Anchor</span>
          <div className="s-anchors">
            {Array.from({ length: 9 }, (_, i) => (
              <button
                key={i}
                type="button"
                aria-label={'Anchor ' + (i + 1)}
                aria-pressed={i === anchor}
                onClick={() => move(i)}
              >
                {i === anchor ? '●' : '·'}
              </button>
            ))}
          </div>
        </div>
      )}
      {warning && <p role="alert">{warning}</p>}
      <button
        className="s-action"
        onClick={() => {
          try {
            w.s.edit(
              {
                ...resizeDoc(w.d, width, height, how, { x: (anchor % 3) / 2, y: Math.floor(anchor / 3) / 2 }),
                fps,
              },
              'Resize project',
            )
            w.close()
          } catch (e) {
            warn((e as Error).message)
          }
        }}
      >
        <Maximize2 size={16} /> Apply size
      </button>
    </>
  )
}
