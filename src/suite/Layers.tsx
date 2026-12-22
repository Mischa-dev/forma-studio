import { Fragment, useState, useRef, useEffect } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Paintbrush,
  Image,
  Package,
  Type,
  Shapes,
  Layers as LayersIcon,
  Maximize2,
  PenTool,
  CircleDashed,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  Plus,
  StickyNote,
  Palette,
  ListChecks,
  Link,
  Frame,
  Component,
  CornerDownRight,
  Ellipsis,
  Group,
  Ungroup,
} from 'lucide-react'
import { type Item } from './model'
import { type Row, inGroup, layerRows, renameGroup } from './groups'
import { hasEffects } from './effectModel'
import { type WorkProps, editCommands } from './workbench'
import { InlineName, IconButton, Popup, Help, cx, type Command } from './widgets'
import { Compositing } from './Inspector'

export function ItemIcon({ item: i, size = 15 }: { item: Item; size?: number }) {
  const Icon =
    (
      {
        image: Image,
        smart: Package,
        text: Type,
        draw: Paintbrush,
        shape: Shapes,
        path: PenTool,
        adjust: SlidersHorizontal,
        note: StickyNote,
        palette: Palette,
        tasks: ListChecks,
        link: Link,
        frame: Frame,
      } as Record<string, typeof Image>
    )[i.type] || LayersIcon
  return <Icon size={size} />
}
function Thumb({ w, i }: { i: Item } & WorkProps) {
  const [url, set] = useState('')
  const src = w.d.sources.find((s) => s.id === i.source)
  useEffect(() => {
    if (!src) {
      set('')
      return
    }
    let active = true
    w.media
      .image(src)
      .then(() => {
        if (active) set(w.media.thumbs.get(src.id) || '')
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [src?.id])
  return (
    <span className={cx('s-thumb', i.type === 'image' && 'checker')}>
      {url ? (
        <img src={url} alt="" />
      ) : i.type === 'shape' ? (
        <span
          style={{
            background: i.color,
            borderRadius: i.shape === 'ellipse' ? '50%' : 2,
            width: '60%',
            height: '63%',
          }}
        />
      ) : (
        <ItemIcon item={i} />
      )}
    </span>
  )
}
export function Layers({
  w,
  extra = [],
  add,
  focus,
}: { extra?: Command[]; add?: Command[]; focus?: (i: Item) => void } & WorkProps) {
  const { s, d } = w
  const i = w.record
  const [edit, rename] = useState(''),
    [over, mark] = useState('')
  const [all, expand] = useState(true)
  const [closed, collapse] = useState<string[]>([])
  const rows = layerRows(d.items, closed)
  const groupBar = ({ id, name: text, depth }: Row['headings'][number]) => {
    const children = d.items.filter((q) => inGroup(q, id))
    const hide = closed.includes(id)
    const hidden = children.every((q) => q.hidden)
    const locked = children.every((q) => q.locked)
    const select = () => s.select(children.map((q) => q.id))
    const patch = (p: Partial<Item>, label: string) =>
      s.update({ items: d.items.map((i) => (inGroup(i, id) ? { ...i, ...p } : i)) }, label)
    const editing = edit === 'group:' + id
    return (
      <div
        key={id}
        className={cx('sl-folder', children.every((q) => s.ids.includes(q.id)) && 'selected')}
        style={depth ? { paddingLeft: 5 + depth * 12 } : undefined}
      >
        <IconButton
          label={(hide ? 'Expand ' : 'Collapse ') + text}
          icon={hide ? ChevronRight : ChevronDown}
          size={14}
          run={() => collapse(hide ? closed.filter((x) => x !== id) : closed.concat(id))}
        />
        <IconButton
          icon={hidden ? EyeOff : Eye}
          label={(hidden ? 'Show all in ' : 'Hide all in ') + text}
          size={14}
          run={() => patch({ hidden: !hidden }, 'Group visibility')}
        />
        {hide ? <Folder size={14} /> : <FolderOpen size={14} />}
        {editing ? (
          <InlineName
            label="Group name"
            value={text}
            maxLength={160}
            close={() => rename('')}
            set={(name) => s.update({ items: d.items.map((i) => renameGroup(i, id, name)) }, 'Rename group')}
          />
        ) : (
          <button
            className="sl-folder-name"
            aria-label={'Select group ' + text}
            title={text + ' · Double-click to rename'}
            onClick={select}
            onDoubleClick={() => rename('group:' + id)}
          >
            {text}
          </button>
        )}
        <small>{children.length}</small>
        <IconButton
          label={(locked ? 'Unlock all in ' : 'Lock all in ') + text}
          icon={locked ? Lock : LockOpen}
          size={13}
          run={() => patch({ locked: !locked }, 'Group lock')}
        />
      </div>
    )
  }
  const last = useRef('')
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!i || last.current === i.id) return
    last.current = i.id
    const item = root.current?.querySelector<HTMLElement>('[data-id="' + i.id + '"]')
    if (item && root.current) {
      const p = item.getBoundingClientRect(),
        b = root.current.getBoundingClientRect()
      if (p.top < b.top || p.bottom > b.bottom) item.scrollIntoView({ block: 'nearest' })
    }
  }, [i?.id])
  function drop(a: string, b: string) {
    mark('')
    if (!a || a === b) return
    const items = d.items.slice()
    const from = items.findIndex((i) => i.id === a),
      to = items.findIndex((i) => i.id === b)
    if (from < 0 || to < 0) return
    items.splice(to, 0, items.splice(from, 1)[0])
    s.update({ items }, 'Reorder layers')
  }
  return (
    <div className={cx('s-layers', !all && 's-collapsed')}>
      <div className="s-panel-title">
        <button type="button" aria-expanded={all} onClick={() => expand(!all)}>
          <LayersIcon size={14} />
          Layers <small>{d.items.length}</small>
        </button>
        <span className="grow" />
        {add && (
          <Popup label="Add layer" commands={add} align="right">
            <Plus size={17} />
          </Popup>
        )}
        <Popup
          label="Layer actions"
          align="right"
          commands={[
            ...(i ? [{ name: 'Rename layer', run: () => rename(i.id) }, ...extra] : []),
            ...editCommands(w),
          ]}
        >
          <Ellipsis size={17} />
        </Popup>
      </div>
      {all && (
        <>
          {d.kind === 'photo' && (
            <div className="s-layer-tools">
              <button
                type="button"
                title="Several designs in one project, exported together"
                onClick={() => w.show('artboards')}
              >
                <Frame size={13} /> Artboards
                {!!d.artboards?.length && <small>{d.artboards.length}</small>}
              </button>
              <button
                type="button"
                title="Copies of a layer you can update together"
                onClick={() => w.show('components')}
              >
                <Component size={13} /> Linked components
              </button>
            </div>
          )}
          {i && d.kind === 'photo' && (
            <div className="s-layer-values">
              <Compositing i={i} set={(p, l, k) => s.patch(i.id, p, l, k ? i.id + k : '')} />
            </div>
          )}
          <div className="s-layer-rows" ref={root}>
            {rows.map(({ item: q, depth, headings, hidden }) => {
              const on = s.ids.includes(q.id)
              const heading = headings.map(groupBar)
              if (hidden) return <Fragment key={q.id}>{heading}</Fragment>
              return (
                <Fragment key={q.id}>
                  {heading}
                  <div
                    data-id={q.id}
                    className={cx(
                      's-layer',
                      depth > 0 && 'sl-child',
                      on && 'selected',
                      over === q.id && 'over',
                      q.hidden && 'hidden-layer',
                    )}
                    style={depth > 1 ? { paddingLeft: 12 + depth * 12 } : undefined}
                    draggable={edit !== q.id}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/x-forma-layer', q.id)
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onDragEnd={() => mark('')}
                    onDragOver={(e) => {
                      if (e.dataTransfer.types.includes('application/x-forma-layer')) {
                        e.preventDefault()
                        mark(q.id)
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      drop(e.dataTransfer.getData('application/x-forma-layer'), q.id)
                    }}
                    onClick={(e) => {
                      if (edit) return
                      if (e.shiftKey && i) {
                        const a = d.items.indexOf(i),
                          b = d.items.indexOf(q)
                        s.select(d.items.slice(Math.min(a, b), Math.max(a, b) + 1).map((it) => it.id))
                      } else s.selectOne(q.id, e.ctrlKey || e.metaKey)
                    }}
                    onDoubleClick={() => focus?.(q)}
                  >
                    <button
                      className="s-btn"
                      aria-label={(q.hidden ? 'Show ' : 'Hide ') + q.name}
                      title="Visibility"
                      onClick={(e) => {
                        e.stopPropagation()
                        s.patch(q.id, { hidden: !q.hidden }, q.hidden ? 'Show layer' : 'Hide layer')
                      }}
                    >
                      {q.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                    {q.clipBelow && <CornerDownRight size={12} />}
                    <Thumb w={w} i={q} />
                    {edit === q.id ? (
                      <InlineName
                        label="Layer name"
                        value={q.name}
                        maxLength={180}
                        close={() => rename('')}
                        set={(name) => s.patch(q.id, { name }, 'Rename layer')}
                      />
                    ) : (
                      <button
                        title={q.name + ' · Double-click to rename'}
                        aria-pressed={on}
                        className="s-layer-name"
                        onDoubleClick={(e) => {
                          e.stopPropagation()
                          rename(q.id)
                        }}
                      >
                        {q.name}
                      </button>
                    )}
                    {hasEffects(q) && (
                      <span className="s-fx" title="Has effects">
                        fx
                      </span>
                    )}
                    {(q.maskSource ||
                      q.strokes?.some((b) => b.mode === 'hide' || b.mode === 'show') ||
                      q.maskInverted) && <CircleDashed size={12} />}

                    <button
                      type="button"
                      className={cx('s-btn', !q.locked && !on && 's-on-hover')}
                      title={q.locked ? 'Unlock' : 'Lock'}
                      aria-label={(q.locked ? 'Unlock ' : 'Lock ') + q.name}
                      onClick={(e) => {
                        e.stopPropagation()
                        s.patch(q.id, { locked: !q.locked }, 'Layer lock')
                      }}
                    >
                      {q.locked ? <Lock size={14} /> : <LockOpen size={14} />}
                    </button>
                  </div>
                </Fragment>
              )
            })}
            {!d.items.length && <Help>Add a layer to get started.</Help>}
          </div>
          <div className="s-layer-foot s-strip distribute">
            <IconButton
              label="Move down  ["
              icon={ArrowDown}
              size={15}
              disabled={!w.enabled}
              run={() => w.order('down')}
            />
            <IconButton
              label="Move up  ]"
              icon={ArrowUp}
              size={15}
              disabled={!w.enabled}
              run={() => w.order('up')}
            />
            <IconButton
              label={i?.group ? 'Ungroup' : 'Group'}
              icon={i?.group ? Ungroup : Group}
              size={15}
              disabled={!i?.group && w.movable.length < 2}
              run={() => w.group(!!i?.group)}
            />
            {focus && (
              <IconButton
                label="Focus selection"
                icon={Maximize2}
                size={14}
                disabled={!i}
                run={() => i && focus(i)}
              />
            )}
            <IconButton label="Duplicate layer" icon={Copy} disabled={!i} size={14} run={w.duplicate} />
            <IconButton label="Delete layer" icon={Trash2} disabled={!w.enabled} size={14} run={w.remove} />
          </div>
        </>
      )}
    </div>
  )
}
