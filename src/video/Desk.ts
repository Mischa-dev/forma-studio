import { FootageSearch } from './footageSearch'
import {
  mediaOf,
  type Item,
  type Lane,
  type Source,
  type Mark,
  type Point,
  type Keyframe,
  nano,
  clamp,
  item,
  lane,
  getTime,
  movieFor,
  unshaped,
} from '../suite/model'
import { type Workbench } from '../suite/workbench'
import { editRange, insertTime, freeze, type RangeEdit } from './edits'
import { sourceItem, encode } from '../suite/media'
import { copyItems, replaceItems } from '../suite/geometry'
import { Player } from './Player'
import { makeTitle } from './titles'
import {
  hasAudio,
  active,
  end,
  frame,
  split,
  trim,
  removeClips,
  detach,
  ensureLane,
  unlocked,
  sourceTime,
  byTrack,
  caption,
  captions,
  setKey,
  modify,
  tween,
  stack,
  changeSpeed,
} from './timeline'

type Panel = 'Clip' | 'Color' | 'Motion' | 'Sound' | 'Sequence'
export type State = {
  panel: Panel
  target: string
  auto: boolean
  snap: boolean
  beat: boolean
  tool: 'select' | 'razor' | 'slip' | 'roll'
  sheet?:
    | 'Transcript cut'
    | 'Multicam'
    | 'Nested sequences'
    | 'curves'
    | 'proxies'
    | 'repair'
    | 'captions'
    | 'lyric film'
    | 'range'
    | 'freeze'
    | 'beat'
    | 'mixer'
    | 'masks'
    | 'keyer'
    | 'object'
    | 'record'
  scale: number
  source: string
  follow: boolean
  expanded: boolean
  /** Changes each time someone asks to see the transitions of a clip. */
  transitions?: number
  showBin: boolean
  showDetails: boolean
}
export class Desk {
  readonly player: Player
  readonly footage: FootageSearch
  private state: State = {
    panel: 'Clip',
    target: '',
    auto: false,
    snap: true,
    beat: false,
    tool: 'select',
    scale: 0,
    source: '',
    follow: true,
    expanded: false,
    showBin: false,
    showDetails: false,
  }
  private listeners = new Set<() => void>()
  private copied: Item[] = []
  animation?: import('./animation/keys').Line
  easing?: import('../suite/model').Curve
  curves = () => {
    if (!this.i || !unlocked(this.d, this.i)) return this.s.tell('Select an unlocked clip first.')
    this.player.pause()
    this.set({ sheet: 'curves' })
  }
  private serial = 0
  get d() {
    return this.w.d
  }
  get s() {
    return this.w.s
  }
  get i() {
    return this.w.record
  }
  get time() {
    return this.player.time
  }
  get track() {
    return this.d.lanes.find((a) => a.id === this.state.target)
  }
  get live() {
    return this.i ? tween(this.player.transformItem(this.i), this.time) : undefined
  }
  get selected() {
    return this.w.movable
  }
  get canCut() {
    return this.w.movable.length || this.d.items.some((i) => active(i, this.time) && unlocked(this.d, i))
  }
  constructor(readonly w: Workbench) {
    this.player = new Player(w)
    this.footage = new FootageSearch(w.media)
  }
  snapshot = () => this.state
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  set = (patch: Partial<State>) => {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((fn) => fn())
  }
  repair = () => {
    if (!this.i || !hasAudio(this.d, this.i) || !unlocked(this.d, this.i))
      return this.s.tell('Choose an unlocked clip with sound first.')
    this.player.pause()
    this.set({ sheet: 'repair' })
  }
  record = () => {
    this.player.pause()
    this.set({ sheet: 'record' })
  }
  captions = () => {
    this.player.pause()
    this.set({ sheet: 'captions' })
  }
  lyricFilm = () => {
    this.player.pause()
    this.set({ sheet: 'lyric film' })
  }
  windows = (sheet: 'masks' | 'keyer' | 'object' = 'masks') => {
    if (!this.i || !['video', 'image'].includes(this.i.type) || !unlocked(this.d, this.i))
      return this.s.tell('Select an unlocked video clip or still.')
    this.player.pause()
    this.set({ sheet })
  }
  prop = (patch: Partial<Item>, label = 'Edit clip', key = '') => {
    const i = this.i
    if (!i || !unlocked(this.d, i)) return
    const next = modify(i, patch, this.time, this.d.fps, this.state.auto)
    this.s.patch(i.id, next, label, key ? i.id + '-' + key : '')
  }
  // A scrub previews one frame locally; it never enters autosave, history or peers until release.
  scrubTransform = () => {
    const initial = this.i
    if (!initial || !unlocked(this.d, initial)) return
    if (this.player.running || this.player.snapshot().waiting) this.player.pause()
    const {
      time,
      d: { fps },
    } = this
    const auto = this.state.auto
    const baseline = tween(initial, time)
    const next = (patch: Partial<Item>) => {
      const current = this.i
      if (
        !current ||
        initial.id !== current.id ||
        current.start !== initial.start ||
        current.duration !== initial.duration ||
        this.d.fps !== fps ||
        this.time !== time ||
        !unlocked(this.d, current)
      )
        return false
      const fields = Object.keys(patch) as (keyof Item)[]
      if (current !== initial) {
        const live = tween(current, time)
        if (fields.some((k) => baseline[k] !== live[k])) return false
      }
      if (fields.every((k) => baseline[k] === patch[k])) return
      return modify(current, patch, time, fps, auto)
    }
    return {
      baseline,
      preview: (patch: Partial<Item>) => {
        try {
          this.player.previewTransform(next(patch) || undefined)
        } catch {
          this.player.previewTransform()
        }
      },
      finish: (patch?: Partial<Item>) => {
        this.player.previewTransform()
        if (!patch) return
        try {
          const item = next(patch)
          if (item) this.s.patch(item.id, item, 'Adjust transform')
          else if (item === false) this.s.tell('The clip changed. Try that adjustment again.')
        } catch (e) {
          this.s.tell((e as Error).message)
        }
      },
    }
  }
  select = (i?: Item, add = false) => {
    if (i) {
      this.s.selectOne(i.id, add)
      this.set({
        target: i.lane || '',
        panel: i.type === 'audio' ? 'Sound' : this.state.panel === 'Sequence' ? 'Clip' : this.state.panel,
      })
    } else this.s.select([])
  }
  focus = (i: Item) => {
    this.select(i)
    if (!active(i, this.time)) this.player.seek(i.start)
    this.set({ showDetails: true, showBin: false })
  }
  trackProp = (patch: Partial<Lane>, track = this.track, key = '') => {
    if (!track) return
    this.s.update(
      { lanes: this.d.lanes.map((a) => (a.id === track.id ? { ...a, ...patch } : a)) },
      'Track settings',
      key ? track.id + key : '',
    )
  }
  addTrack = (type: Lane['type']) => {
    const d = this.d
    if (d.lanes.length >= 64) {
      this.s.tell('This sequence has reached the 64 track limit.')
      return
    }
    const title = type === 'audio' ? 'Audio' : type === 'picture' ? 'Video' : 'Graphics'
    const track = lane(type, title + ' ' + (d.lanes.filter((a) => a.type === type).length + 1))
    const index = type === 'audio' ? d.lanes.length : 0
    this.s.update({ lanes: [...d.lanes.slice(0, index), track, ...d.lanes.slice(index)] }, 'Add track')
    this.set({ target: track.id, panel: 'Sequence' })
    this.s.select([])
  }
  orderTrack = (by: number, track = this.track) => {
    if (!track) return
    const lanes = this.d.lanes.slice(),
      j = lanes.indexOf(track)
    lanes.splice(clamp(j + by, 0, lanes.length - 1), 0, lanes.splice(j, 1)[0])
    this.s.update({ lanes }, 'Move track')
  }
  removeTrack = (track = this.track) => {
    if (!track || track.locked) return
    if (this.d.items.some((i) => i.lane === track.id)) {
      this.s.tell('Move or remove the clips on this track first.')
      return
    }
    this.s.update(
      {
        lanes: this.d.lanes
          .filter((l) => l.id !== track.id)
          .map((l) =>
            l.sound?.duckBy === track.id ? { ...l, sound: { ...l.sound, duckBy: undefined } } : l,
          ),
      },
      'Remove track',
    )
    this.set({ target: '' })
  }
  mark = (at = this.time) => {
    if (this.d.markers.length >= 2000) return
    const m: Mark = {
      id: nano(),
      name: 'Marker ' + (this.d.markers.length + 1),
      at: frame(at, this.d.fps),
      color: '#ffbb83',
    }
    this.s.update({ markers: [...this.d.markers, m].sort((a, b) => a.at - b.at) }, 'Marker')
  }
  changeMark = (m: Mark, patch?: Partial<Mark>, key = '') => {
    this.s.update(
      {
        markers: patch
          ? this.d.markers.map((a) => (a.id === m.id ? { ...a, ...patch } : a))
          : this.d.markers.filter((a) => a.id !== m.id),
      },
      patch ? 'Edit marker' : 'Remove marker',
      key,
    )
  }
  addSources = async (files: File[], at?: Point, seconds?: number, binOnly = false, target?: string) => {
    const sources: Source[] = [],
      subs: string[] = []
    for (const [j, file] of files.entries()) {
      if (/\.(srt|vtt|lrc)$/i.test(file.name)) {
        if (file.size > 4 * 1024 * 1024) throw Error('Choose a subtitle file under 4 MB.')
        subs.push(await file.text())
      } else {
        this.s.setBusy('Reading ' + (j + 1) + ' / ' + files.length + ' · ' + file.name)
        sources.push(await this.w.media.add(file))
      }
    }
    let d = this.d
    if (sources.length + d.sources.length > 500) throw Error('A project can hold up to 500 media files.')
    const first = sources.find((q) => q.mime.startsWith('video/') && q.width && q.height)
    let shaped = ''
    if (seconds && sources.length && !d.items.length && sources[0].width)
      d = { ...d, width: sources[0].width, height: sources[0].height }
    else if (first && unshaped(d) && Math.abs(first.width / first.height / (d.width / d.height) - 1) > 0.01) {
      // A phone clip makes a tall movie, so it fills the screen it was filmed for.
      d = { ...d, ...movieFor(first.width, first.height) }
      shaped = 'The movie is now ' + d.width + ' × ' + d.height + ' to match your clip. Change it in File → Project settings.'
    }
    const collection = sources.slice()
    d = { ...d, sources: [...d.sources, ...collection] }
    let clips: Item[] = []
    if (!binOnly)
      for (const src of sources) {
        const type = src.mime.startsWith('audio') ? 'audio' : 'picture'
        const result = ensureLane(d, type, target || this.state.target)
        d = result.d
        const prior = clips.filter((i) => i.lane === result.track.id)
        const old = d.items.filter((i) => i.lane === result.track.id)
        const start = prior.length
          ? Math.max(...prior.map(end))
          : at
            ? Math.max(0, at.x)
            : Math.max(0, ...old.map(end))
        const span = src.duration || seconds || 4
        clips.push(sourceItem(src, d, { lane: result.track.id, start, duration: span }))
      }
    for (const data of subs) {
      const l = lane('title', 'Subtitles', '#ffc28d')
      const rows = captions(data, d, l.id, at?.x || 0)
      if (!rows.length) throw Error('No valid SRT, WebVTT or LRC captions found.')
      if (d.lanes.length >= 64) throw Error('Remove an unused track first.')
      d = { ...d, lanes: [l, ...d.lanes] }
      clips.push(...rows)
    }
    if (d.items.length + clips.length > 3000) throw Error('A sequence can contain up to 3,000 clips.')
    this.s.edit({ ...d, items: [...d.items, ...clips] }, subs.length ? 'Import captions' : 'Import media')
    if (clips.length) {
      this.select(clips[0])
      this.player.seek(clips[0].start)
      this.set({ showBin: false })
    } else if (sources.length) this.set({ source: sources[0].id })
    if (shaped) this.s.tell(shaped)
  }
  place = (
    src: Source,
    at?: number,
    target?: string,
    insert: boolean | 'overwrite' = false,
    span?: { a: number; b: number },
  ) => {
    const type = src.mime.startsWith('audio') ? 'audio' : 'picture'
    const explicit = this.d.lanes.find((l) => l.id === target && !l.locked)
    if (explicit && (explicit.type === 'audio') !== (type === 'audio')) {
      this.s.tell('Choose a matching track.')
      return
    }
    const { d, track } = explicit
      ? { d: this.d, track: explicit }
      : ensureLane(this.d, type, target || this.state.target)
    const t =
      at === undefined
        ? Math.max(0, ...d.items.filter((i) => i.lane === track.id).map(end))
        : Math.max(0, frame(at, d.fps))
    const q = sourceItem(src, d, {
      lane: track.id,
      start: t,
      offset: span?.a || 0,
      duration: span ? span.b - span.a : src.duration || 4,
    })
    try {
      if (d.items.length >= 3000 || end(q) > 86400)
        throw Error('Shorten this sequence or remove a clip first.')
      const edit =
        insert === 'overwrite'
          ? editRange(d, t, end(q), 'Lift', track.id).doc
          : insert
            ? insertTime(d, t, q.duration, track.id)
            : d
      if (edit.items.length >= 3000) throw Error('This edit would exceed 3,000 clips.')
      this.s.edit(
        { ...edit, items: [...edit.items, q] },
        insert === 'overwrite' ? 'Overwrite edit' : insert ? 'Insert edit' : 'Place clip',
      )
    } catch (e) {
      this.s.tell((e as Error).message)
      return
    }
    this.select(q)
    this.player.seek(t)
    this.set({ showBin: false })
  }
  removeSource = (src: Source) => {
    if (this.d.items.some((i) => mediaOf(i).includes(src.id))) {
      this.s.tell('This source is still in use on the timeline.')
      return
    }
    this.s.update({ sources: this.d.sources.filter((a) => a.id !== src.id) }, 'Remove source')
    this.set({ source: '' })
  }
  addAdjustment = () => {
    const { d, player: p } = this
    if (d.lanes.length >= 64 || d.items.length >= 3000)
      return this.s.tell('Remove an unused track or clip first.')
    const layer =
      d.lanes.find((l) => l.name === 'Adjustments' && !l.locked && l.type === 'title') ||
      lane('title', 'Adjustments', '#d3b6ff')
    const marked = p.snapshot().from || p.snapshot().to
    const [start, to] = marked ? p.range : this.i ? [this.i.start, end(this.i)] : [this.time, p.duration]
    const q = item('adjust', 'Adjustment', {
      x: d.width / 2,
      y: d.height / 2,
      w: d.width,
      h: d.height,
      start,
      duration: to > start ? to - start : 4,
      lane: layer.id,
    })
    this.s.edit(
      { ...d, lanes: d.lanes.includes(layer) ? d.lanes : [layer, ...d.lanes], items: [...d.items, q] },
      'Add adjustment clip',
    )
    this.select(q)
    p.seek(start, true)
    this.set({ panel: 'Color', showBin: false, showDetails: true })
  }
  /** Put the keyboard in the words of the selected title, ready to type over. */
  typeNow = () => {
    const before = document.activeElement
    // Wait out the click that added it. Anyone already typing in a field by then keeps it.
    window.setTimeout(() => {
      const now = document.activeElement
      if (now !== before && now?.matches('input, textarea, select')) return
      const t = document.querySelector<HTMLTextAreaElement>('.movie-editor textarea[aria-label="Edit text"]')
      t?.focus()
      t?.select()
    }, 60)
  }
  newGraphic = (type: 'text' | 'shape' | 'caption' | 'motion', motion: Item['motion'] = 'spectrum') => {
    const selected = this.d.lanes.find((a) => a.id === this.state.target && a.type === 'title' && !a.locked)
    const { d, track } = ensureLane(this.d, 'title', selected?.id)
    const start = Math.max(0, frame(this.time, d.fps))
    const common = {
      lane: track.id,
      start,
      x: d.width / 2,
      y: d.height / 2,
      w: d.width * 0.74,
      h: d.height * 0.3,
      duration: 4,
    }
    const q =
      type === 'caption'
        ? caption(d, track.id, 'Add a caption', start)
        : type === 'text'
          ? item('text', 'New title', {
              ...common,
              text: 'New title',
              font: 'Space Grotesk Variable',
              weight: 650,
              size: clamp(Math.min(d.width, d.height) * 0.124, 1, 8192),
              tracking: -1,
              shadow: 7,
              shadowY: 3,
            })
          : type === 'motion'
            ? item('motion', motion[0].toUpperCase() + motion.slice(1), {
                ...common,
                motion,
                w: d.width * 0.7,
                h: d.height * (motion === 'orbit' || motion === 'pulse' ? 0.72 : 0.34),
                density: motion === 'ribbon' ? 21 : 60,
                duration: Math.max(3, getTime(d) - start),
                color: '#bda9ff',
              })
            : item('shape', 'Shape', {
                ...common,
                w: d.width * 0.33,
                shape: 'box',
                radius: 20,
                color: '#c4adff',
              })
    this.s.edit({ ...d, items: [...d.items, q] }, 'Add ' + type)
    this.select(q)
    this.set({ panel: 'Clip', showBin: false, showDetails: true })
    if (type === 'caption' || type === 'text') this.typeNow()
  }
  razor = (ids = this.s.ids, time = this.time) => {
    const result = split(this.d, ids, time)
    if (!result.ids.length) {
      this.s.tell('Put the playhead inside a selected clip, at least a frame from an edge.')
      return
    }
    this.s.edit(result.doc, 'Split')
    this.s.select(result.ids)
  }
  trimHere = (edge: 'in' | 'out') => {
    const t = frame(this.time, this.d.fps)
    const selected = this.selected.filter((i) => active(i, t))
    if (!selected.length) {
      this.s.tell('Move the playhead inside a clip.')
      return
    }
    const changed = selected.map((i) =>
      trim(
        i,
        edge === 'in' ? Math.min(t, end(i) - 1 / this.d.fps) : i.start,
        edge === 'out' ? Math.max(t, i.start + 1 / this.d.fps) : end(i),
        this.d.fps,
        this.d.sources.find((src) => src.id === i.source),
      ),
    )
    this.s.edit(replaceItems(this.d, changed), 'Trim ' + edge)
  }
  delete = (ripple = false) => {
    this.s.edit(removeClips(this.d, this.s.ids, ripple), ripple ? 'Ripple delete' : 'Delete clips')
    this.s.select([])
  }
  detach = () => {
    if (!this.i) return
    const next = detach(this.d, this.i)
    if (this.d === next) return this.s.tell('Choose an unlocked video with audio.')
    this.s.edit(next, 'Detach audio')
    this.select(next.items.at(-1))
  }
  copy = () => {
    this.copied = this.w.selected
    this.s.tell('Copied ' + this.copied.length + ' clips')
  }
  private pasteAt = (clips: Item[], t: number) => {
    const offset = t - Math.min(...clips.map((i) => i.start))
    const pasted = copyItems(clips, 0, 0)
      .filter(
        (i) =>
          unlocked(this.d, i) &&
          byTrack(this.d, i) &&
          mediaOf(i).every((id) => this.d.sources.some((s) => s.id === id)),
      )
      .map((i) => ({ ...i, start: Math.max(0, i.start + offset) }))
    if (pasted.length) this.w.add(pasted, 'Copy clips')
    else this.s.tell('Copy an unlocked clip first.')
  }
  duplicate = () => {
    if (this.selected.length) this.pasteAt(this.selected, Math.max(...this.selected.map(end)))
  }
  paste = () => {
    if (!this.copied.length) return false
    this.pasteAt(this.copied, this.time)
    return true
  }
  markSelected = () => {
    const clips = this.w.selected
    if (!clips.length) return this.s.tell('Choose a clip first.')
    this.player.set({ from: Math.min(...clips.map((i) => i.start)), to: Math.max(...clips.map(end)) })
  }
  rangeEdit = (op: RangeEdit) => {
    const p = this.player
    if (!p.snapshot().from && !p.snapshot().to) {
      this.set({ sheet: 'range' })
      return
    }
    p.pause()
    const [a, b] = p.range
    try {
      const result = editRange(this.d, a, b, op)
      this.s.edit(result.doc, op + ' range')
      this.s.select(result.selected)
      this.set({ sheet: undefined })
      const start = op === 'Keep' ? 0 : op === 'Repeat' ? b : a
      if (op === 'Repeat') p.set({ from: b, to: b + (b - a) })
      else if (op !== 'Lift') p.clear()
      p.seek(start, true)
    } catch (e) {
      this.s.tell((e as Error).message)
    }
  }
  hold = async (seconds: number, insert: boolean) => {
    const i = this.i,
      d = this.d,
      at = frame(this.time, d.fps)
    const src = d.sources.find((q) => q.id === i?.source)
    if (!src || !i || i.type !== 'video' || !active(i, at) || !unlocked(d, i))
      return this.s.tell('Select an unlocked video clip at the playhead.')
    if (d.sources.length >= 500) return this.s.tell('Remove an unused media file first.')
    await this.s.task('Decoding full frame…', async () => {
      const { sourceStill } = await import('./encode')
      const c = await sourceStill(this.w.media, src, sourceTime(i, at))
      const png = await encode(c)
      const image = await this.w.media.add(
        new File([png], src.name.split('.')[0].slice(0, 128) + ' still.png', { type: 'image/png' }),
      )
      if (this.d !== d) throw Error('The sequence changed. Please try the freeze again.')
      const result = freeze(d, i, image, at, frame(seconds, d.fps), insert)
      this.s.edit(result.doc, 'Freeze frame')
      this.select(result.item)
      this.set({ sheet: undefined })
      this.player.clear()
      this.player.seek(at)
    })
  }
  transitions = (clip = this.i || stack(this.d, this.time).findLast((i) => unlocked(this.d, i))) => {
    if (!clip || clip.type === 'audio') return this.s.tell('Select a picture or title first.')
    this.select(clip)
    this.set({
      panel: 'Clip',
      transitions: (this.state.transitions || 0) + 1,
      showDetails: true,
      showBin: false,
    })
  }
  addTitle = (name: string) => {
    const chosen = this.d.lanes.find((l) => l.id === this.state.target && l.type === 'title' && !l.locked)
    const { d, track } = ensureLane(this.d, 'title', chosen?.id)
    const items = makeTitle(d, name, Math.max(0, frame(this.time, d.fps)), track.id)
    if (d.items.length + items.length > 3000) return this.s.tell('A sequence can contain up to 3,000 clips.')
    this.s.edit({ ...d, items: [...d.items, ...items] }, 'Add title · ' + name)
    this.select(items.find((i) => i.type === 'text'))
    this.set({ panel: 'Clip', showBin: false, showDetails: true })
    // Titles start empty as they animate in, so move to where the words can be read.
    if (!this.player.running) this.player.seek(items[0].start + Math.min(1.5, items[0].duration / 2))
  }
  setSpeed = (speed: number) => {
    if (this.i) this.prop(changeSpeed(this.i, speed), 'Speed', 'speed')
  }
  addKey = (mode?: Keyframe['ease']) => {
    const i = this.i
    if (!i || !unlocked(this.d, i)) return
    const a = tween(i, this.time)
    const values =
      i.type === 'audio'
        ? { volume: a.volume }
        : {
            x: a.x,
            y: a.y,
            rotation: a.rotation,
            scale: a.scale,
            opacity: a.opacity,
            ...(i.type === 'video' ? { volume: a.volume } : {}),
          }
    this.s.patch(i.id, setKey(i, this.time, this.d.fps, values, mode), 'Set keyframe')
  }
  removeKey = (k: Keyframe) => {
    if (this.i)
      this.s.patch(this.i.id, { keys: this.i.keys?.filter((a) => a.id !== k.id) }, 'Delete keyframe')
  }
  prevEdit = (direction: number) => {
    const points = [
      0,
      ...this.d.items.flatMap((i) => [i.start, end(i)]),
      ...this.d.markers.map((m) => m.at),
    ].filter((p) => (p - this.time) * direction > 0.5 / this.d.fps)
    if (points.length) this.player.seek(direction > 0 ? Math.min(...points) : Math.max(...points))
  }
  nudge = (delta: number) => {
    const selected = this.selected
    if (!selected.length) return
    const dx = Math.max(-Math.min(...selected.map((i) => i.start)), delta / this.d.fps)
    this.s.edit(
      replaceItems(
        this.d,
        selected.map((i) => ({ ...i, start: Math.max(0, i.start + dx) })),
      ),
      'Nudge clips',
      'nudge',
    )
  }
}
