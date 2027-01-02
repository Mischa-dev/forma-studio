import { themed } from '../look/look'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  AlignLeft,
  AlignRight,
  AlignCenter,
  Bold,
  Italic,
  Underline,
  Link,
  Unlink,
  FlipHorizontal2,
  FlipVertical2,
  RotateCw,
  RotateCcw,
  Square,
  SquareDashed,
  ArrowUpToLine,
  ArrowDownToLine,
  ArrowDown,
  ArrowUp,
  Group as GroupIcon,
  Ungroup,
  Copy,
  Trash2,
  Plus,
  Minus,
} from 'lucide-react'
import { FontPicker } from './FontPicker'
import { type Doc, type Grade, type Item, docSchema, clamp, layerBlends, itemDimensions } from './model'
import { repeatItems, sized, sharedBox, withFrameContents, transformSet, replaceItems } from './geometry'
import { LookActions, Balance, LUTControls } from './ColorTools'
import { looks } from './grade'
import { lookAt, lookKeys, restyle, restyleAll, retext } from './richText'
import { type WorkProps } from './workbench'
import { Color, IconButton, Group, Help, Num, Reset, Select, Slider, trackPointer } from './widgets'

export type Update = (patch: Partial<Item>, label?: string, key?: string) => void
export type InspectorProps = { i: Item; set: Update }
function Pattern({ w }: { w: WorkProps['w'] }) {
  const video = w.d.kind === 'video',
    board = w.d.kind === 'board'
  const [copies, count] = useState(board ? 5 : 3),
    [dx, x] = useState(video ? 0 : board ? 300 : 42),
    [dy, y] = useState(board ? 240 : 0)
  const [columns, cols] = useState(board ? 3 : 0),
    [rotate, angle] = useState(0),
    [scale, size] = useState(100),
    [fade, opacity] = useState(100)
  const [delay, offset] = useState<number>()
  const sequential = w.movable.length
    ? Math.max(...w.movable.map((i) => i.start + i.duration)) - Math.min(...w.movable.map((i) => i.start))
    : 0
  function apply() {
    try {
      const items = repeatItems(w.d, w.movable, {
        copies,
        dx,
        dy,
        columns,
        rotate,
        scale: scale / 100,
        fade: fade / 100,
        delay,
      })
      if (!docSchema.safeParse({ ...w.d, items: [...w.d.items, ...items] }).success)
        throw Error('Choose a smaller spacing or fewer copies.')
      w.add(items, 'Step and repeat')
    } catch (e) {
      w.s.tell((e as Error).message)
    }
  }
  return (
    <Group title="Step and repeat" initial={false}>
      <div className="s-grid2">
        <Num compact label="Copies" value={copies} set={(v) => count(Math.round(v))} min={1} max={32} />
        <Num compact label="Columns" value={columns} set={(v) => cols(Math.round(v))} min={0} max={33} />
        <Num compact label="Step X" unit="px" value={dx} set={x} />
        <Num compact label="Step Y" unit="px" value={dy} set={y} />
        <Num compact label="Rotate by" unit="°" value={rotate} set={angle} min={-360} max={360} />
        <Num compact label="Scale by" unit="%" value={scale} set={size} min={10} max={300} />
        <Num
          compact
          label="Retain opacity"
          caption="Opacity"
          unit="%"
          value={fade}
          set={opacity}
          min={0}
          max={100}
        />
        {video && (
          <Num
            compact
            label="Delay"
            unit="s"
            value={delay ?? sequential}
            step={1 / w.d.fps}
            min={0}
            max={86400}
            set={offset}
          />
        )}
      </div>
      <Help>
        Set columns to 0 for a straight line. Each step builds on the previous one.
        {video ? ' Shorten delay to overlap clips.' : ''}
      </Help>
      <button className="s-action" disabled={!w.enabled} onClick={apply}>
        Create {copies * w.movable.length} copies
      </button>
    </Group>
  )
}
export function Arrange({ w }: { w: WorkProps['w'] }) {
  const tools = [
    ['left', 'Align left', AlignStartVertical],
    ['center', 'Center horizontally', AlignCenterVertical],
    ['right', 'Align right', AlignEndVertical],
    ['top', 'Align top', AlignStartHorizontal],
    ['middle', 'Center vertically', AlignCenterHorizontal],
    ['bottom', 'Align bottom', AlignEndHorizontal],
    ['spaceX', 'Distribute horizontally', AlignHorizontalSpaceAround],
    ['spaceY', 'Distribute vertically', AlignVerticalSpaceAround],
  ] as const
  const n = w.movable.length
  return (
    <>
      <div className="s-strip distribute">
        {tools.map(([how, name, Icon]) => (
          <IconButton
            key={how}
            label={name}
            icon={Icon}
            disabled={!n || (how.includes('space') && n < 3)}
            run={() => w.align(how)}
            size={14}
          />
        ))}
      </div>
      <Pattern w={w} />
    </>
  )
}
export function Transform({
  i,
  set,
  doc,
  align,
  video = false,
  initial = true,
  startScrub,
}: {
  doc: Doc
  align?: WorkProps['w']
  initial?: boolean
  video?: boolean
  startScrub?: () =>
    | {
        baseline: Item
        preview: (patch: Partial<Item>) => void
        finish: (patch?: Partial<Item>) => void
      }
    | undefined
} & InspectorProps) {
  const [ratio, keep] = useState(true)
  const scrub = (read: (base: Item) => number, patch: (n: number, base: Item) => Partial<Item>) =>
    startScrub &&
    (() => {
      const gesture = startScrub()
      if (!gesture) return
      const { baseline } = gesture
      return {
        initial: read(baseline),
        preview: (n: number) => gesture.preview(patch(n, baseline)),
        finish: (n?: number) => gesture.finish(n === undefined ? undefined : patch(n, baseline)),
      }
    })
  const videoResize = (key: 'w' | 'h', n: number, base: Item): Partial<Item> => {
    if (!ratio) return { [key]: clamp(n, itemDimensions.min, itemDimensions.max) }
    const { min, max } = itemDimensions
    const factor = clamp(n / base[key], min / Math.min(base.w, base.h), max / Math.max(base.w, base.h))
    return { w: clamp(base.w * factor, min, max), h: clamp(base.h * factor, min, max) }
  }
  function setVideoSize(key: 'w' | 'h', value: number) {
    const patch = videoResize(key, value, i)
    // At a linked bound, both values may already match without any edit.
    if ((patch.w ?? i.w) === i.w && (patch.h ?? i.h) === i.h) return
    set(patch, 'Resize', 'dimensions')
  }
  function resize(w: number, h: number) {
    const next = sized(i, w, h, ratio)
    const { size, styles, inside, contours, lettering, strokes, path, tracking, outline, radius, shadow, shadowX, shadowY, effects } = next
    set(
      { w: next.w, h: next.h, size, styles, inside, contours, lettering, strokes, path, tracking, outline, radius, shadow, shadowX, shadowY, effects },
      'Resize',
      'dimensions',
    )
  }
  function fit(cover: boolean) {
    const n = (cover ? Math.max : Math.min)(doc.width / i.w, doc.height / i.h)
    set(
      { x: doc.width / 2, y: doc.height / 2, scale: clamp(n, 0.001, 100) },
      cover ? 'Fill canvas' : 'Fit to canvas',
    )
  }
  return (
    <Group
      title="Transform"
      initial={initial}
      trail={
        <div className="s-strip">
          <IconButton
            icon={FlipHorizontal2}
            label="Flip horizontally"
            active={i.flipX}
            run={() => set({ flipX: !i.flipX }, 'Flip horizontal')}
          />
          <IconButton
            icon={FlipVertical2}
            label="Flip vertically"
            active={i.flipY}
            run={() => set({ flipY: !i.flipY }, 'Flip vertical')}
          />
          <Reset
            label="Center and reset rotation"
            run={() =>
              set(
                { x: doc.width / 2, y: doc.height / 2, rotation: 0, scale: 1, flipX: false, flipY: false },
                'Reset transform',
              )
            }
          />
        </div>
      }
    >
      <div className="s-grid2">
        <Num
          compact
          label="Position X"
          caption="X"
          value={i.x}
          set={(x) => set({ x }, 'Position', 'x')}
          scrub={scrub(
            (base) => base.x,
            (x) => ({ x }),
          )}
        />
        <Num
          compact
          label="Position Y"
          caption="Y"
          value={i.y}
          set={(y) => set({ y }, 'Position', 'y')}
          scrub={scrub(
            (base) => base.y,
            (y) => ({ y }),
          )}
        />
      </div>
      <div className="s-linked">
        <Num
          compact
          label="Width"
          caption="W"
          value={i.w}
          min={video ? itemDimensions.min : 1}
          max={video ? itemDimensions.max : 100000}
          set={(w) => (video ? setVideoSize('w', w) : resize(w, ratio ? Math.max(1, (w / i.w) * i.h) : i.h))}
          scrub={scrub(
            (base) => base.w,
            (w, base) => videoResize('w', w, base),
          )}
        />
        <IconButton
          icon={ratio ? Link : Unlink}
          label="Lock aspect ratio"
          active={ratio}
          size={13}
          run={() => keep(!ratio)}
        />
        <Num
          compact
          label="Height"
          caption="H"
          value={i.h}
          min={video ? itemDimensions.min : 1}
          max={video ? itemDimensions.max : 100000}
          set={(h) => (video ? setVideoSize('h', h) : resize(ratio ? Math.max(1, (h / i.h) * i.w) : i.w, h))}
          scrub={scrub(
            (base) => base.h,
            (h, base) => videoResize('h', h, base),
          )}
        />
      </div>
      <div className="s-grid2">
        <Num
          compact
          label="Scale"
          unit="%"
          value={i.scale * 100}
          reset={100}
          min={0.1}
          max={10000}
          set={(n) => set({ scale: n / 100 }, 'Scale', 'scale')}
          scrub={scrub(
            (base) => base.scale * 100,
            (n) => ({ scale: n / 100 }),
          )}
        />
        <Num
          compact
          label="Rotation"
          caption="∠"
          unit="°"
          value={i.rotation}
          reset={0}
          min={-36000}
          max={36000}
          set={(rotation) => set({ rotation }, 'Rotate', 'rotation')}
          scrub={scrub(
            (base) => base.rotation,
            (rotation) => ({ rotation }),
          )}
        />
      </div>
      {doc.kind !== 'board' && (
        <div className="s-strip">
          <button className="s-chip grow" onClick={() => fit(false)}>
            Fit
          </button>
          <button className="s-chip grow" onClick={() => fit(true)}>
            Fill
          </button>
          <IconButton
            label="Rotate left"
            icon={RotateCcw}
            size={14}
            run={() => set({ rotation: (i.rotation - 90) % 360 }, 'Rotate')}
          />
          <IconButton
            label="Rotate right"
            icon={RotateCw}
            size={14}
            run={() => set({ rotation: (i.rotation + 90) % 360 }, 'Rotate')}
          />
        </div>
      )}
      {align && <Arrange w={align} />}
    </Group>
  )
}
export function Selection({ w }: WorkProps) {
  const anyGroup = w.movable.some((i) => i.group)
  const items = w.movable.filter((i) => !i.hidden && i.type !== 'adjust' && i.type !== 'audio')
  const box = sharedBox(items)
  const change = (patch: Partial<Item>, key = '') => {
    if (!box) return
    const children = w.d.kind === 'board' ? withFrameContents(w.d.items, items) : items
    const next = transformSet(children, box, { ...box, ...patch })
    w.s.edit(
      (d) => replaceItems(d, next),
      'Transform selection',
      key ? 'selection-' + key + items.map((i) => i.id).join('') : '',
    )
  }
  return (
    <Group title={w.selected.length + ' selected'} always>
      <Arrange w={w} />
      <div className="s-strip distribute">
        <IconButton icon={ArrowDownToLine} label="Send to back" run={() => w.order('back')} />
        <IconButton icon={ArrowDown} label="Send backward" run={() => w.order('down')} />
        <IconButton icon={ArrowUp} label="Bring forward" run={() => w.order('up')} />
        <IconButton icon={ArrowUpToLine} label="Bring to front" run={() => w.order('front')} />
        <i />
        <IconButton
          icon={anyGroup ? Ungroup : GroupIcon}
          label={anyGroup ? 'Ungroup' : 'Group selection'}
          run={() => w.group(anyGroup)}
        />
        <IconButton icon={Copy} label="Duplicate" run={w.duplicate} />
        <IconButton icon={Trash2} label="Delete" run={w.remove} />
      </div>
      {box && (
        <>
          <div className="s-grid2">
            <Num label="Selection X" caption="X" compact value={box.x} set={(x) => change({ x }, 'x')} />
            <Num label="Selection Y" caption="Y" compact value={box.y} set={(y) => change({ y }, 'y')} />
          </div>
          <div className="s-grid2">
            <Num
              label="Selection width"
              caption="W"
              compact
              min={1}
              value={box.w}
              set={(v) => change({ w: v }, 'size')}
            />
            <Num
              label="Selection height"
              caption="H"
              compact
              min={1}
              value={box.h}
              set={(v) => change({ w: (v * box.w) / box.h }, 'size')}
            />
          </div>
          <div className="s-strip distribute">
            <IconButton
              label="Flip selection horizontally"
              icon={FlipHorizontal2}
              run={() => change({ flipX: true })}
            />
            <IconButton
              label="Flip selection vertically"
              icon={FlipVertical2}
              run={() => change({ flipY: true })}
            />
            <IconButton
              label="Rotate selection left"
              icon={RotateCcw}
              run={() => change({ rotation: -90 })}
            />
            <IconButton label="Rotate selection right" icon={RotateCw} run={() => change({ rotation: 90 })} />
          </div>
        </>
      )}
      <Slider
        label="Opacity"
        unit="%"
        reset={100}
        value={(w.record?.opacity ?? 1) * 100}
        set={(n) => w.patch({ opacity: n / 100 }, 'Opacity', 'opacity')}
      />
      <Help>
        Drag a corner to scale together. Alt scales from the center. Shift snaps rotation to 15° steps.
      </Help>
    </Group>
  )
}

type Letters = { id: string; from: number; to: number }
/** Lets a workspace show typing on the picture, in step with the text field. */
export type OnPicture = {
  moved: (field?: HTMLTextAreaElement) => void
  key: (field: HTMLTextAreaElement, e: KeyboardEvent<HTMLTextAreaElement>) => void
  fit: (next: Item, before: Item, typed: boolean) => Partial<Item>
}
export function TypeTools({
  i,
  set: change,
  range,
  picture,
}: InspectorProps & { range?: (letters?: Letters) => void; picture?: OnPicture }) {
  const set: typeof change = (p, label, key) =>
    change(picture ? { ...p, ...picture.fit({ ...i, ...p }, i, 'text' in p) } : p, label, key)
  const [picked, pickLetters] = useState<Letters>()
  const field = useRef<HTMLTextAreaElement>(null)
  const text = i.text || ''
  // Only some of the letters, or the whole layer. Captions have one style.
  const part =
    i.type === 'text' && picked?.id === i.id && picked.to <= text.length && picked.to - picked.from < text.length
      ? picked
      : undefined
  useEffect(() => {
    range?.(part)
  }, [part?.id, part?.from, part?.to])
  useEffect(() => () => range?.(), [])
  const look = part ? { ...i, ...lookAt(i, part.from) } : i
  const props = (p: Partial<Item>, key = Object.keys(p)[0]) => {
    const own = Object.fromEntries(Object.entries(p).filter(([k]) => (lookKeys as readonly string[]).includes(k)))
    if (part && Object.keys(own).length)
      set({ styles: restyle(i, part.from, part.to, own) }, 'Typography', key + '-' + part.from + '-' + part.to)
    else set(restyleAll(i, p), 'Typography', key)
  }
  function selected(t: HTMLTextAreaElement) {
    const { selectionStart: from, selectionEnd: to } = t
    pickLetters(to > from ? { id: i.id, from, to } : undefined)
    if (document.activeElement === t) picture?.moved(t)
  }
  // React reports letters picked by hand, but not those picked by a command.
  const latest = useRef(selected)
  latest.current = selected
  useEffect(() => {
    const t = field.current
    const pick = () => t && latest.current(t)
    t?.addEventListener('select', pick)
    return () => t?.removeEventListener('select', pick)
  }, [])
  const chosen = part && text.slice(part.from, part.to).replace(/\s+/g, ' ')
  return (
    <Group title={i.type === 'caption' ? 'Caption' : 'Typography'} always>
      <textarea
        ref={field}
        aria-label="Edit text"
        className="s-copy"
        rows={3}
        maxLength={32000}
        value={text}
        onSelect={(e) => selected(e.currentTarget)}
        onFocus={(e) => picture?.moved(e.currentTarget)}
        onBlur={() => picture?.moved()}
        onKeyDown={(e) => {
          picture?.key(e.currentTarget, e)
          if (e.key !== 'Escape') return
          e.stopPropagation()
          e.currentTarget.blur()
        }}
        onChange={(e) => {
          // Letters picked before are gone once they are typed over. The select event can come too late to say so.
          selected(e.currentTarget)
          picture?.moved(e.currentTarget)
          set(
            {
              text: e.target.value,
              ...(i.styles ? { styles: retext(i, e.target.value) } : {}),
              name: (e.target.value.trim().split('\n')[0] || 'Text').slice(0, 90),
            },
            'Typography',
            'text',
          )
        }}
      />
      {i.type === 'text' && (
        <div className="s-strip s-letters" aria-live="polite">
          {part ? (
            <>
              <span>
                Styling “{chosen!.length > 18 ? chosen!.slice(0, 17) + '…' : chosen}”
              </span>
              <button
                className="s-chip"
                onClick={() => {
                  field.current?.setSelectionRange(0, 0)
                  pickLetters(undefined)
                }}
              >
                Style all
              </button>
            </>
          ) : (
            <span>Select some letters above to style only those.</span>
          )}
          {i.styles && !part && (
            <button className="s-chip" onClick={() => set({ styles: undefined }, 'Clear letter styles')}>
              Make all the same
            </button>
          )}
        </div>
      )}
      <FontPicker label="Font" value={look.font || 'Inter Variable'} set={(font) => props({ font })} />
      <div className="s-grid2">
        <Num
          label="Font size"
          min={1}
          max={8192}
          compact
          caption="Aa"
          value={look.size || 48}
          set={(size) => props({ size })}
        />
        <Num
          label="Weight"
          compact
          min={100}
          max={1000}
          step={100}
          value={look.weight || 400}
          set={(weight) => props({ weight })}
        />
      </div>
      <div className="s-strip distribute">
        <IconButton
          label="Bold"
          icon={Bold}
          active={(look.weight || 400) >= 600}
          run={() => props({ weight: (look.weight || 400) >= 600 ? 400 : 700 })}
        />
        <IconButton label="Italic" icon={Italic} active={look.italic} run={() => props({ italic: !look.italic })} />
        <IconButton
          label="Underline"
          icon={Underline}
          active={look.underline}
          run={() => props({ underline: !look.underline })}
        />
        <i />
        {(
          [
            ['left', AlignLeft],
            ['center', AlignCenter],
            ['right', AlignRight],
          ] as const
        ).map(([align, Icon]) => (
          <IconButton
            key={align}
            label={'Align text ' + align}
            icon={Icon}
            active={(i.align || 'center') === align}
            run={() => props({ align })}
          />
        ))}
      </div>
      <div className="s-grid2">
        <Num
          label="Tracking"
          compact
          caption="AV"
          min={-1024}
          max={1024}
          step={0.5}
          value={look.tracking || 0}
          set={(tracking) => props({ tracking })}
        />
        <Num
          label="Leading"
          compact
          min={0.5}
          max={4}
          step={0.05}
          value={i.leading || 1.14}
          set={(leading) => props({ leading })}
        />
      </div>
      <Color label="Text color" value={look.color} set={(color) => props({ color })} />
      <div className="s-strip">
        <button className="s-chip grow" onClick={() => props({ textBox: i.textBox ? undefined : '#121314' })}>
          {i.textBox ? 'Remove background' : 'Add background'}
        </button>
        {i.textBox && (
          <Color label="Text background" value={i.textBox} set={(textBox) => props({ textBox })} compact />
        )}
      </div>
    </Group>
  )
}
export function ShapeTools({ i, set }: InspectorProps) {
  return (
    <Group title={i.type === 'shape' ? 'Shape' : 'Path'} always>
      {i.type === 'shape' ? (
        <Select
          label="Geometry"
          values={
            ['box', 'ellipse', 'triangle', 'diamond', 'polygon', 'star', 'line', 'arrow', 'gradient'] as const
          }
          value={i.shape || 'box'}
          set={(shape) => set({ shape, ink: shape === 'gradient' ? undefined : i.ink }, 'Shape')}
        />
      ) : i.contours ? null : (
        <div className="s-strip">
          <button
            className="s-chip grow"
            aria-pressed={i.closed}
            onClick={() => set({ closed: !i.closed }, 'Close path')}
          >
            Closed
          </button>
          <button
            className="s-chip grow"
            aria-pressed={i.smooth}
            onClick={() => set({ smooth: !i.smooth }, 'Smooth path')}
          >
            Smooth
          </button>
        </div>
      )}
      {i.shape === 'gradient' ? (
        <>
          {(i.colors || [i.color, i.strokeColor || '#000000']).map((v, j) => (
            <div className="s-strip" key={j}>
              <Color
                label={'Stop ' + (j + 1)}
                value={v}
                set={(color) => {
                  const colors = [...(i.colors || [i.color, i.strokeColor || '#000000'])]
                  colors[j] = color
                  set({ colors }, 'Gradient', 'gradient')
                }}
              />
              {(i.colors || []).length > 2 && (
                <IconButton
                  icon={Minus}
                  label="Remove stop"
                  run={() => set({ colors: i.colors?.filter((_, k) => k !== j) })}
                />
              )}
            </div>
          ))}
          <button
            className="s-chip"
            disabled={(i.colors?.length || 0) >= 10}
            onClick={() =>
              set({ colors: [...(i.colors || [i.color, i.strokeColor || '#000000']), '#ffffff'] }, 'Add stop')
            }
          >
            <Plus size={13} /> Color stop
          </button>
          <Slider
            label="Angle"
            min={-180}
            max={180}
            unit="°"
            value={i.gradientAngle ?? 45}
            set={(gradientAngle) => set({ gradientAngle }, 'Gradient', 'gradientAngle')}
          />
        </>
      ) : i.ink ? null : (
        <div className="s-strip">
          <Color
            label="Fill"
            value={i.color}
            set={(color) => set({ color, fill: true, ink: undefined }, 'Fill', 'fill')}
          />
          <IconButton
            icon={i.fill === false ? SquareDashed : Square}
            label="Enable fill"
            active={i.fill !== false}
            run={() => set({ fill: i.fill === false }, 'Fill')}
          />
        </div>
      )}
    </Group>
  )
}
export function Compositing({ i, set }: InspectorProps) {
  return (
    <>
      <Select
        label="Blend"
        value={i.blend}
        values={layerBlends}
        set={(blend) => set({ blend }, 'Blend mode')}
        format={(v) =>
          v === 'source-over' ? 'Normal' : v.replace(/-/g, ' ').replace(/^\w/, (x) => x.toUpperCase())
        }
      />
      <Slider
        label="Opacity"
        unit="%"
        reset={100}
        value={i.opacity * 100}
        set={(v) => set({ opacity: v / 100 }, 'Opacity', 'opacity')}
      />
    </>
  )
}
export function Appearance({
  i,
  set,
  composite = true,
  initial = true,
}: InspectorProps & { composite?: boolean; initial?: boolean }) {
  return (
    <Group title="Appearance" initial={initial}>
      {composite && <Compositing i={i} set={set} />}
      {(i.type === 'shape' || i.type === 'image' || i.type === 'smart' || i.type === 'video' || i.textBox) && (
        <Num
          label="Corner radius"
          value={i.radius || 0}
          min={0}
          max={10000}
          unit="px"
          set={(radius) => set({ radius }, 'Round corners', 'radius')}
        />
      )}
      {['shape', 'path', 'text', 'caption'].includes(i.type) && (
        <div className="s-strip">
          <Num
            label="Stroke"
            value={i.outline || 0}
            min={0}
            max={1024}
            unit="px"
            set={(outline) => set({ outline }, 'Stroke', 'outline')}
          />
          <Color
            compact
            label="Stroke color"
            value={i.strokeColor || '#000000'}
            set={(strokeColor) => set({ strokeColor }, 'Stroke color', 'strokeColor')}
          />
        </div>
      )}
      <div className="s-strip">
        <Num
          label="Shadow blur"
          value={i.shadow || 0}
          min={0}
          max={1000}
          unit="px"
          set={(shadow) => set({ shadow }, 'Shadow', 'shadow')}
        />
        <Color
          compact
          label="Shadow color"
          value={i.shadowColor || '#000000'}
          set={(shadowColor) => set({ shadowColor }, 'Shadow color', 'shadowColor')}
        />
      </div>
      {!!i.shadow && (
        <Slider
          label="Shadow opacity"
          unit="%"
          reset={100}
          value={(i.shadowOpacity ?? 1) * 100}
          set={(n) => set({ shadowOpacity: n / 100 }, 'Shadow opacity', 'shadowOpacity')}
        />
      )}
      {!!i.shadow && (
        <div className="s-grid2">
          <Num
            label="Shadow X"
            compact
            caption="X"
            value={i.shadowX || 0}
            set={(shadowX) => set({ shadowX }, 'Shadow', 'shadowX')}
          />
          <Num
            label="Shadow Y"
            compact
            caption="Y"
            value={i.shadowY || 0}
            set={(shadowY) => set({ shadowY }, 'Shadow', 'shadowY')}
          />
        </div>
      )}
    </Group>
  )
}
type Channel = 'curve' | 'redCurve' | 'greenCurve' | 'blueCurve'
const channelNames: Record<Channel, string> = {
  curve: 'RGB',
  redCurve: 'Red',
  greenCurve: 'Green',
  blueCurve: 'Blue',
}
function Curves({ grade, apply }: { grade: Grade; apply: (g: Grade) => void }) {
  const [channel, choose] = useState<Channel>('curve')
  const points = grade[channel]?.length
    ? grade[channel]!
    : ([
        [0, 0],
        [1, 1],
      ] as [number, number][])
  const color = themed(
    { curve: '#e7e9ea', redCurve: '#ff886b', greenCurve: '#a7f1ab', blueCurve: '#82a4ff' }[channel],
  )
  const update = (p: [number, number][]) => apply({ [channel]: p })
  return (
    <Group title="Curves" initial={false} trail={<Reset label="Reset curve" run={() => update([])} />}>
      <Select
        label="Channel"
        value={channel}
        values={Object.keys(channelNames) as Channel[]}
        format={(v) => channelNames[v]}
        set={choose}
      />
      <svg
        className="s-curve"
        role="application"
        aria-label="Tone curve"
        viewBox="0 0 256 172"
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const x = clamp((e.clientX - r.left) / r.width, 0, 1),
            y = clamp(1 - (e.clientY - r.top) / r.height, 0, 1)
          const p = points.slice()
          let k = p.findIndex(([a, b]) => Math.hypot(x - a, y - b) < 0.052)
          if (e.altKey || e.button === 2) {
            if (k > 0 && k < p.length - 1) {
              p.splice(k, 1)
              update(p)
            }
            return
          }
          if (k < 0) {
            if (p.length >= 32 || x < 0.006 || x > 0.994) return
            k = p.findIndex(([a]) => a > x)
            if (k < 1) return
            p.splice(k, 0, [x, y])
            update(p)
          }
          const a = k ? p[k - 1][0] + 0.004 : 0,
            b = k === p.length - 1 ? 1 : p[k + 1][0] - 0.004
          trackPointer(e, (ev) => {
            const next = p.slice()
            next[k] = [
              k === 0 ? 0 : k === p.length - 1 ? 1 : clamp((ev.clientX - r.left) / r.width, a, b),
              clamp(1 - (ev.clientY - r.top) / r.height, 0, 1),
            ]
            update(next)
          })
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {[1, 2, 3].map((n) => (
          <path key={n} d={'M' + n * 64 + ' 0V172 M0 ' + n * 43 + 'H256'} stroke={themed('#ffffff1a')} />
        ))}
        <path d="M0 172L256 0" stroke={themed('#ffffff40')} strokeDasharray="4 4" />
        <polyline
          fill="none"
          stroke={color}
          strokeWidth={2}
          points={points.map(([x, y]) => x * 256 + ',' + (1 - y) * 172).join(' ')}
        />
        {points.map(([x, y], j) => (
          <circle
            key={j}
            cx={x * 256}
            cy={(1 - y) * 172}
            r={4}
            stroke={color}
            strokeWidth={2}
            fill={themed('#15171a')}
          />
        ))}
      </svg>
      <Help>Drag points to shape the curve. Alt-click a point to remove it.</Help>
    </Group>
  )
}
type GradeKey = Extract<
  { [K in keyof Grade]-?: NonNullable<Grade[K]> extends number ? K : never }[keyof Grade],
  string
>
const controls: [string, [GradeKey, string, number?, number?, number?][]][] = [
  [
    'Light',
    [
      ['exposure', 'Exposure', -4, 4, 0.05],
      ['contrast', 'Contrast'],
      ['brightness', 'Brightness'],
      ['highlights', 'Highlights'],
      ['shadows', 'Shadows'],
      ['whites', 'Whites'],
      ['blacks', 'Blacks'],
    ],
  ],
  [
    'Color',
    [
      ['warmth', 'Temperature'],
      ['tint', 'Tint'],
      ['vibrance', 'Vibrance'],
      ['saturation', 'Saturation', -100, 150],
      ['hue', 'Hue', -180, 180],
      ['mono', 'Monochrome', 0],
    ],
  ],
  [
    'Detail',
    [
      ['sharpen', 'Sharpen', 0],
      ['blur', 'Blur', 0, 80, 0.5],
      ['vignette', 'Vignette'],
      ['grain', 'Grain', 0],
      ['fade', 'Fade', 0],
    ],
  ],
  [
    'Effects',
    [
      ['split', 'RGB split', -80, 80],
      ['posterize', 'Posterize', 0, 32],
      ['pixelate', 'Pixelate', 0, 150],
      ['solarize', 'Solarize', 0],
      ['invert', 'Invert', 0],
      ['sepia', 'Sepia', 0],
    ],
  ],
]
export function Grading({ i, set, pick, w }: InspectorProps & { w: WorkProps['w']; pick?: () => void }) {
  const grade = i.grade || {}
  function apply(p: Grade) {
    set({ grade: { ...grade, ...p } }, 'Adjust color', Object.keys(p)[0])
  }
  return (
    <>
      <Group
        title="Looks"
        trail={
          <div className="s-strip">
            <LookActions {...{ i, w, set, grade, apply }} />
            <Reset label="Reset all adjustments" run={() => set({ grade: {} }, 'Reset adjustments')} />
          </div>
        }
      >
        <div className="s-looks">
          {Object.entries(looks).map(([label, value]) => (
            <button
              key={label}
              className="s-chip"
              onClick={() =>
                set(
                  {
                    grade: {
                      ...value,
                      key: grade.key,
                      tolerance: grade.tolerance,
                      softness: grade.softness,
                      spill: grade.spill,
                    },
                  },
                  'Look · ' + label,
                )
              }
            >
              {label}
            </button>
          ))}
        </div>
      </Group>
      <LUTControls {...{ i, w, grade, set, apply }} />
      {controls.map(([name, list], j) => (
        <Group
          key={name}
          title={name}
          initial={j === 0}
          trail={
            <Reset
              label={'Reset ' + name.toLowerCase()}
              run={() => apply(Object.fromEntries(list.map(([key]) => [key, 0])))}
            />
          }
        >
          {list.map(([k, label, min = -100, max = 100, step = 1]) => (
            <Slider
              key={k}
              label={label}
              value={grade[k] || 0}
              min={min}
              max={max}
              step={step}
              set={(n) => apply({ [k]: n })}
            />
          ))}
        </Group>
      ))}
      <Balance grade={grade} apply={apply} />
      <Curves grade={grade} apply={apply} />
      {i.type !== 'adjust' && (
        <Group
          title="Chroma key"
          initial={false}
          trail={<Reset label="Disable chroma key" run={() => apply({ tolerance: 0 })} />}
        >
          <Color label="Key color" value={grade.key || '#00ff00'} set={(key) => apply({ key })} />
          {pick && (
            <button className="s-chip" onClick={pick}>
              Sample on canvas
            </button>
          )}
          <Slider label="Tolerance" value={grade.tolerance || 0} set={(tolerance) => apply({ tolerance })} />
          <Slider
            label="Softness"
            value={grade.softness ?? 20}
            reset={20}
            set={(softness) => apply({ softness })}
          />
          <Slider
            label="Spill removal"
            value={grade.spill ?? 40}
            reset={40}
            set={(spill) => apply({ spill })}
          />
        </Group>
      )}
    </>
  )
}
