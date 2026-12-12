import { home, localKey } from './home'
import { loopProject } from './range'
import type { MasterOptions } from './mastering'
import { performanceProject, queue, scene, restart, appendScene, type Cells } from './scenes'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  clamp,
  uid,
  endBeat,
  type Track,
  type Project,
  type Instrument,
  type Note,
  type Clip,
  type Selection,
} from './model'
import { demo, blank, makeTrack, makePattern } from './music'
import { applyDelta, projectDelta } from './delta'
import { saveVersion } from './library'
import { makeSampler } from './samplerVoice'
import { engine } from './audio'
import {
  connectMidi,
  importAudio,
  importMidi,
  readProject,
  startMic,
  exportMidi,
  writeProject,
} from './media'
import { connect, validRoom, roomId } from './sync'
import { persist, download, splitClip, sliceClip } from './utils'

const clock = {
  value: 8,
  listeners: new Set<() => void>(),
  change(v: number) {
    clock.value = v
    clock.listeners.forEach((f) => f())
  },
  listen(f: () => void) {
    clock.listeners.add(f)
    return () => clock.listeners.delete(f)
  },
  snapshot: () => clock.value,
}
export const useBeat = () => useSyncExternalStore(clock.listen, clock.snapshot)
export type Panel =
  | 'Instrument'
  | 'Piano Roll'
  | 'Mixer'
  | 'Effects'
  | 'Audio'
  | 'Pitch'
  | 'Flex'
  | 'MIDI FX'
  | 'Sampler'
  | 'Takes'
export type LibraryPage = 'All' | 'Loops' | 'Samples' | 'Instruments'
export type Dialog =
  | 'house'
  | 'share'
  | 'help'
  | 'add'
  | 'export'
  | 'record'
  | 'midi'
  | 'project'
  | 'track'
  | 'clip'
  | 'new'
  | 'demo'
  | 'timing'
  | 'versions'
  | 'marker'
  | ''
export type Tool = 'Select' | 'Draw' | 'Split' | 'Erase' | 'Automate'
const keys = 'awsedftgyhujkolp;'
const initRoom = new URLSearchParams(location.hash.slice(1)).get('room') || ''
export const keyboardNotes = keys
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
export function useStudio() {
  const [project, setProject] = useState(demo)
  const current = useRef(project)
  const [sel, setSel] = useState<Selection>(() => ({
    trackId: project.tracks[0].id,
    clipId: project.tracks[0].clips[0]?.id,
  }))
  const [ready, setReady] = useState(false),
    [saved, setSaved] = useState('Loading')
  const [panel, setPanel] = useState<Panel>('Instrument'),
    [height, setHeight] = useState(0)
  const [folded, setFolded] = useState(window.innerHeight < 500)
  const [ai, showAssistant] = useState(false)
  const [sounds, setSounds] = useState<{ tab: LibraryPage; search: string } | null>(
    window.innerWidth >= 980 ? { tab: 'All', search: '' } : null,
  )
  const [grid, showGrid] = useState(false)
  const inGrid = useRef(false)
  const [cells, storeCells] = useState<Cells>({})
  const queued = useRef<Cells>({})
  const oldBeat = useRef(0)
  function setCells(next: Cells) {
    queued.current = next
    storeCells(next)
  }
  function setGrid(value: boolean) {
    if (inGrid.current === value) return
    if (recordingRef.current) {
      tell('Finish recording before switching views.')
      return
    }
    stop()
    if (value) {
      oldBeat.current = clock.value
      if (!Object.keys(queued.current).length) setCells(scene(current.current, 0))
    }
    clock.change(value ? 0 : oldBeat.current)
    inGrid.current = value
    showGrid(value)
  }
  function launch(next: Cells, whole = true) {
    const p = current.current
    if (!running.current) {
      const choices = restart(whole ? next : { ...queued.current, ...next })
      if (!Object.values(choices).some((x) => x.clip)) {
        setCells({})
        return
      }
      setCells(choices)
      void play(0)
      return
    }
    const update = queue(p, queued.current, next, engine.position(), whole)
    setCells(update)
  }
  function capture(bars: number) {
    try {
      const next = appendScene(current.current, queued.current, bars)
      setGrid(false)
      edit(next)
      setLoop(true)
      seek(next.loopStart)
      setZoom(1)
      tell('Appended ' + bars + ' bars to the arrangement.')
    } catch (e) {
      tell(errorText(e))
    }
  }
  const [markerId, setMarkerId] = useState('')
  function setAi(open: boolean) {
    showAssistant(open)
    if (open) setSounds(null)
  }
  function openSounds(tab: LibraryPage = 'All', search = '') {
    showAssistant(false)
    setSounds({ tab, search })
    show('')
  }
  function marker(id = '') {
    setMarkerId(id)
    show('marker')
  }
  function adopt(t: Track, panel: Panel = 'Instrument', replace = false) {
    const p = current.current
    if (!replace && p.tracks.length >= 128) throw new Error('A project can hold 128 tracks.')
    if (replace && t.instrument !== 'audio' && track.instrument !== 'audio') {
      const next = {
        ...track,
        ...t,
        id: track.id,
        color: track.color,
        volume: track.volume,
        mute: track.mute,
        solo: track.solo,
        pan: track.pan,
        clips: track.clips,
        program: t.program,
        sampler: t.sampler,
        mapping: t.mapping,
      }
      modTrack(track, next)
      choose(next, clip)
      tell('Changed instrument to ' + t.name)
    } else {
      patch({ tracks: [...p.tracks, t] })
      choose(t, t.clips[0])
      scrollTrack(t.id)
      setArm('')
    }
    openPanel(panel)
    if (window.innerWidth < 980) setSounds(null)
  }
  function sampleClip(c = clip) {
    if (!c?.audio) return
    const p = current.current
    if (p.tracks.length >= 128) {
      tell('A project can hold 128 tracks.')
      return
    }
    adopt(makeSampler(c, p.bpm, p.tracks.length), 'Sampler')
    show('')
  }
  async function bounce(t: Track) {
    if (!t.clips.length) return
    setBusy('Bouncing ' + t.name + ' to audio…')
    const p = current.current
    try {
      if (p.tracks.length >= 128) throw new Error('A project can hold 128 tracks.')
      const rendered = await engine.render({
        ...p,
        master: 1,
        fx: undefined,
        tracks: [{ ...t, solo: false, mute: false }],
      })
      const c = await importAudio(rendered, t.name + ' bounce', p.bpm, 0)
      if (p !== current.current) {
        tell('The arrangement changed. Bounce again to include the latest edits.')
        return
      }
      const next: Track = {
        ...makeTrack('audio', p.tracks.length),
        name: c.name,
        solo: t.solo,
        clips: [c],
        volume: 1,
      }
      const tracks = p.tracks.flatMap((x) =>
        x.id === t.id ? [{ ...t, mute: true, solo: false }, next] : [x],
      )
      patch({ tracks })
      choose(next, c)
      scrollTrack(next.id)
      openPanel('Audio')
      tell('Bounced to audio. The original track is muted.')
    } catch (e) {
      tell(errorText(e))
    } finally {
      setBusy('')
    }
  }
  const [tool, setTool] = useState<Tool>('Select')
  const [dialog, show] = useState<Dialog>('')
  const [toast, setToast] = useState('')
  const timer = useRef(0)
  const clipboard = useRef<Clip | null>(null)
  const [playing, setPlaying] = useState(false),
    [loop, setLoop] = useState(true),
    [metro, setMetro] = useState(false)
  const [octave, setOct] = useState(4)
  const [snap, setSnap] = useState(1),
    [zoom, setZoom] = useState(1)
  const guest = useRef(validRoom(initRoom))
  const [room, setRoom] = useState(validRoom(initRoom) ? initRoom : '')
  const [name, setName] = useState(
    home.hosted ? home.user : 'Producer ' + Math.floor(10 + Math.random() * 90),
  )
  const [peers, setPeers] = useState<string[]>([]),
    [status, setStatus] = useState('')
  const following = useRef(false)
  const [follow, setFollow] = useState(false)
  const socket = useRef<ReturnType<typeof connect> | null>(null)
  const [midi, setMidi] = useState<string[] | null>(null)
  const midiDetach = useRef<(() => void) | null>(null)
  const [busy, setBusy] = useState('')
  const [held, setHeld] = useState<number[]>([])
  const active = useRef(new Map<number, Track>())
  const [recording, setRecording] = useState(false)
  const [countIn, setCountIn] = useState(0)
  const preparing = useRef(false)
  const [arm, setArm] = useState('')
  const recordingRef = useRef<null | {
    track: Track
    from: number
    to?: number
    preRoll: number
    started: boolean
    notes: Note[]
    mic?: Awaited<ReturnType<typeof startMic>>
    down: Map<number, Note>
  }>(null)
  const track = project.tracks.find((t) => t.id === sel.trackId) || project.tracks[0]
  const clip = track.clips.find((c) => c.id === sel.clipId)
  const history = useRef<{ past: Project[]; next: Project[]; last?: string; time: number }>({
    past: [],
    next: [],
    time: 0,
  })
  const lastPlayback = useRef(0),
    running = useRef(false)
  const now = useRef({ track, loop, metro, room, snap })
  now.current = { track, loop, metro, room, snap }
  const fileInput = useRef<HTMLInputElement>(null)
  const ref = useRef(
    {} as {
      stop: () => void
      note: (pitch: number, velocity: number) => void
      hotkey: (e: KeyboardEvent) => void
    },
  )
  function tell(msg: string) {
    setToast(msg)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 3400)
  }
  function choose(t: Track, c?: Clip) {
    setSel({ trackId: t.id, clipId: c?.id })
    if (c?.audio || (!c && t.instrument === 'audio'))
      setPanel((p) => (['Instrument', 'Piano Roll', 'MIDI FX', 'Sampler'].includes(p) ? 'Audio' : p))
    else
      setPanel((p) =>
        p === 'Audio' || p === 'Pitch' || p === 'Takes' || p === 'Flex' || (p === 'Sampler' && !t.sampler)
          ? t.sampler
            ? 'Sampler'
            : 'Instrument'
          : p,
      )
  }
  function openPanel(p: Panel) {
    if (['Pitch', 'Effects', 'Sampler', 'Takes', 'MIDI FX', 'Flex'].includes(p) && !height)
      setHeight(Math.max(315, Math.min(355, window.innerHeight * 0.34)))
    setPanel(p)
    setFolded(false)
  }
  function resetHistory() {
    history.current = { past: [], next: [], time: 0 }
  }
  const sequence = useRef(0)
  function apply(p: Project, send = true) {
    if (current.current === p) return
    current.current = p
    setProject(p)
    setSaved('Saving')
    if (send && socket.current) {
      const active = socket.current,
        order = ++sequence.current
      if (home.hosted) setStatus('Saving')
      active.send(p)?.then(
        () => {
          if (home.hosted && socket.current === active && sequence.current === order) setStatus('Live')
        },
        () => tell('Could not sync. Save a project copy before leaving.'),
      )
    }
    if (running.current && !inGrid.current) engine.load(p).catch(() => tell('Unable to load a sample'))
  }
  function edit(p: Project, group?: string) {
    if (current.current === p) return
    const previous = current.current
    if (p.tracks.length > 128) {
      tell('A project can have up to 128 tracks.')
      return
    }
    // When a full-song loop grows, keep newly recorded or imported bars audible.
    if (p.tracks !== previous.tracks && p.loopStart === 0 && p.loopEnd === previous.loopEnd) {
      const last = (x: Project) =>
        Math.max(0, ...x.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)))
      const old = last(previous),
        end = last(p)
      if (old <= p.loopEnd && end > p.loopEnd)
        p = { ...p, loopEnd: Math.min(32768, Math.ceil(end / p.beats) * p.beats) }
    }
    const h = history.current
    if (!group || h.last !== group || Date.now() - h.time > 850) {
      h.past.push(current.current)
      if (h.past.length > 60) h.past.shift()
    }
    h.last = group
    h.time = Date.now()
    h.next = []
    apply(p)
  }
  function undo(redo = false) {
    const h = history.current,
      p = (redo ? h.next : h.past).pop()
    if (!p) return
    ;(redo ? h.past : h.next).push(current.current)
    h.last = undefined
    apply(p)
    if (!p.tracks.some((x) => x.id === sel.trackId)) {
      const t = p.tracks[0]
      choose(t, t.clips[0])
    }
  }
  function patch(v: Partial<Project>, group?: string) {
    edit({ ...current.current, ...v }, group)
  }
  function modTrack(t: Track, v: Partial<Track>, group?: string) {
    patch({ tracks: current.current.tracks.map((x) => (x.id === t.id ? { ...x, ...v } : x)) }, group)
  }
  function modClip(t: Track, c: Clip, v: Partial<Clip>, group?: string) {
    const target = current.current.tracks.find((x) => x.id === t.id)
    if (target)
      modTrack(target, { clips: target.clips.map((x) => (x.id === c.id ? { ...x, ...v } : x)) }, group)
  }
  function addTrack(i: Instrument, pattern = false) {
    const p = current.current,
      t = makeTrack(i, p.tracks.length)
    if (pattern && i !== 'audio')
      t.clips = [makePattern(t, p, Math.floor(clock.value / p.beats) * p.beats, 4)]
    patch({ tracks: [...p.tracks, t] })
    choose(t, t.clips[0])
    openPanel(i === 'audio' ? 'Audio' : i === 'drums' && pattern ? 'Piano Roll' : 'Instrument')
    show('')
    setArm('')
    scrollTrack(t.id)
  }
  function scrollTrack(id: string) {
    setTimeout(
      () => document.getElementById('t-' + id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
      40,
    )
  }
  function removeTrack(t: Track) {
    const tracks = project.tracks.filter((x) => x.id !== t.id)
    if (!tracks.length) tracks.push(makeTrack('lead'))
    patch({ tracks })
    choose(tracks[0])
    show('')
  }
  function moveTrack(t: Track, delta: number) {
    const tracks = [...current.current.tracks]
    const at = tracks.findIndex((x) => x.id === t.id)
    if (at < 0 || !tracks[at + delta]) return
    tracks.splice(at, 1)
    tracks.splice(at + delta, 0, t)
    patch({ tracks })
    scrollTrack(t.id)
  }
  function duplicateTrack(t: Track) {
    const copy = { ...t, id: uid(), name: t.name + ' copy', clips: t.clips.map((c) => ({ ...c, id: uid() })) }
    patch({ tracks: [...project.tracks, copy] })
    choose(copy, copy.clips[0])
    scrollTrack(copy.id)
    show('')
  }
  function addClip(t: Track, start: number, pattern = false) {
    if (t.instrument === 'audio') {
      choose(t)
      seek(start)
      fileInput.current?.click()
      return
    }
    const bars = 4,
      duration = Math.min(
        project.beats * bars,
        ...t.clips.filter((c) => c.start > start).map((c) => c.start - start),
      )
    const c = pattern
      ? makePattern(t, project, start, bars)
      : { id: uid(), name: t.name, start, duration, notes: [] }
    modTrack(t, { clips: [...t.clips, c] })
    choose(t, c)
    openPanel('Piano Roll')
  }
  function duplicate(t = track, c = clip) {
    if (!c) return
    let start = c.start + c.duration
    // Never hide another region under an exact duplicate.
    for (const other of [...t.clips].sort((a, b) => a.start - b.start)) {
      if (other.start < start + c.duration && other.start + other.duration > start)
        start = other.start + other.duration
    }
    const copy = { ...c, id: uid(), start }
    modTrack(t, { clips: [...t.clips, copy] })
    choose(t, copy)
  }
  function paste() {
    const c = clipboard.current
    if (!c) return
    if (!!c.audio !== (track.instrument === 'audio')) {
      tell('Select an ' + (c.audio ? 'audio' : 'instrument') + ' track first.')
      return
    }
    const copy = { ...c, id: uid(), start: clock.value }
    if (track.clips.some((x) => x.start < copy.start + copy.duration && x.start + x.duration > copy.start)) {
      tell('Choose an empty space in the timeline, then paste.')
      return
    }
    modTrack(track, { clips: [...track.clips, copy] })
    choose(track, copy)
  }
  function remove(t = track, c = clip) {
    if (!c) return
    modTrack(t, { clips: t.clips.filter((x) => x.id !== c!.id) })
    choose(t)
  }
  function split(t = track, c = clip, at = clock.value) {
    if (!c) return
    const v = splitClip(t, c, at, project)
    if (v === t) tell('Place the playhead inside the clip to split it.')
    else modTrack(t, v)
  }
  function transpose(amount: number) {
    if (!clip) return
    modClip(
      track,
      clip,
      clip.audio
        ? { pitch: clamp((clip.pitch || 0) + amount, -12, 12) }
        : { notes: clip.notes.map((n) => ({ ...n, pitch: clamp(n.pitch + amount, 0, 127) })) },
    )
  }
  function seek(v: number) {
    if (recordingRef.current) return
    if (inGrid.current) {
      if (running.current) stop()
      setCells(restart(queued.current))
      clock.change(0)
      return
    }
    clock.change(Math.max(0, v))
    if (running.current) {
      engine.play(current.current, clock.value, now.current.loop, now.current.metro)
      socket.current?.transport(true, clock.value, now.current.loop)
    }
  }
  function stop(rewind = false, broadcast = true) {
    const relay = broadcast && !inGrid.current && running.current && !recordingRef.current
    lastPlayback.current++
    if (running.current) clock.change(engine.position())
    running.current = false
    engine.stop()
    setPlaying(false)
    setCountIn(0)
    if (recordingRef.current) finishRecording()
    if (rewind) {
      clock.change(0)
      if (inGrid.current) setCells(restart(queued.current))
    }
    if (relay) socket.current?.transport(false, clock.value, now.current.loop)
  }
  async function play(from = clock.value, followEvent?: { at: number; cycle: boolean }) {
    const token = ++lastPlayback.current
    try {
      if (!recordingRef.current) await engine.ready(current.current)
      if (token !== lastPlayback.current) return
      const p = inGrid.current ? performanceProject(current.current, queued.current) : current.current
      if (followEvent) {
        from += (Math.max(0, performance.now() - followEvent.at) * p.bpm) / 60000
        if (followEvent.cycle && from >= p.loopEnd)
          from = p.loopStart + ((from - p.loopEnd) % (p.loopEnd - p.loopStart))
        setLoop(followEvent.cycle)
      }
      if (from >= endBeat(p) && !recordingRef.current && !followEvent) from = 0
      engine.play(
        p,
        from,
        inGrid.current || ((followEvent?.cycle ?? now.current.loop) && !recordingRef.current),
        now.current.metro,
        recordingRef.current?.preRoll,
      )
      const take = recordingRef.current
      if (take) {
        const begin = () => {
          if (recordingRef.current !== take || lastPlayback.current !== token) return
          const lead = engine.leadTime()
          if (take.preRoll && lead > 0.005) {
            setTimeout(begin, Math.max(5, (lead - 0.003) * 1000))
            return
          }
          try {
            take.mic?.start()
            take.started = true
          } catch (error) {
            ref.current.stop()
            tell(errorText(error))
          }
        }
        begin()
      }
      if (!inGrid.current && !followEvent && !recordingRef.current)
        socket.current?.transport(true, from, now.current.loop)
      running.current = true
      setPlaying(true)
      clock.change(from)
      function tick() {
        if (!running.current || token !== lastPlayback.current) return
        const pos = engine.position()
        const r = recordingRef.current
        if (r?.preRoll) setCountIn(Math.min(r.preRoll, Math.ceil((engine.leadTime() * p.bpm) / 60)))
        if (r?.to !== undefined && pos >= r.to) {
          ref.current.stop()
          clock.change(r.to)
          return
        }
        if (inGrid.current && pos + 0.1 < clock.value) setCells(restart(queued.current))
        clock.change(pos)
        if (
          !inGrid.current &&
          !recordingRef.current &&
          !now.current.loop &&
          pos >= endBeat(current.current)
        ) {
          ref.current.stop()
          clock.change(0)
          return
        }
        requestAnimationFrame(tick)
      }
      tick()
    } catch (e) {
      tell('Audio could not start. ' + errorText(e))
      recordingRef.current?.mic?.cancel()
      recordingRef.current = null
      setRecording(false)
    }
  }
  function togglePlay() {
    if (running.current) stop()
    else if (inGrid.current && !Object.values(queued.current).some((x) => x.clip))
      launch(scene(current.current, 0))
    else play()
  }
  useEffect(() => {
    const p = grid ? performanceProject(project, cells) : project
    engine.update(p, grid || (loop && !recordingRef.current), metro)
    if (grid && running.current)
      engine.load(project).catch(() => tell('Could not prepare a sound for playback.'))
  }, [project, loop, metro, grid, cells])
  function note(pitch: number, velocity: number) {
    const r = recordingRef.current
    const on = velocity > 0
    if (on && active.current.has(pitch)) note(pitch, 0)
    const t = on ? r?.track || now.current.track : active.current.get(pitch)
    if (!t || t.instrument === 'audio') return
    if (on) {
      active.current.set(pitch, t)
      engine.noteOn(t, pitch, velocity)
    } else {
      active.current.delete(pitch)
      engine.noteOff(t.id, pitch)
    }
    socket.current?.note(t.id, pitch, velocity)
    setHeld([...active.current.keys()])
    if (r?.started && !r.mic) {
      const rel = Math.max(0, engine.position() - r.from)
      if (on) {
        const n = { id: uid(), pitch, velocity, start: rel, duration: 0.25 }
        r.down.set(pitch, n)
        r.notes.push(n)
      } else {
        const n = r.down.get(pitch)
        if (n) n.duration = Math.max(0.06, rel - n.start)
        r.down.delete(pitch)
      }
    }
  }
  async function record(mic: boolean, bars = 0, punch = false) {
    if (inGrid.current) setGrid(false)
    if (recordingRef.current || preparing.current) return
    preparing.current = true
    show('')
    if (running.current) stop()
    const p = current.current
    let t = p.tracks.find((t) => t.id === arm) || track
    if (mic ? t.instrument !== 'audio' : t.instrument === 'audio')
      t = makeTrack(mic ? 'audio' : 'piano', p.tracks.length)
    try {
      await engine.ready(p)
      const stream = mic ? await startMic() : undefined
      if (current.current !== p) {
        stream?.cancel()
        tell('The project changed while preparing. Start the take again.')
        return
      }
      const from = punch ? p.loopStart : clock.value
      const preRoll = bars * p.beats
      recordingRef.current = {
        track: t,
        from,
        to: punch ? p.loopEnd : undefined,
        preRoll,
        started: false,
        mic: stream,
        notes: [],
        down: new Map(),
      }
      setCountIn(preRoll)
      setRecording(true)
      setArm(t.id)
      await play(from)
    } catch (e) {
      tell('Recording unavailable. ' + errorText(e))
    } finally {
      preparing.current = false
    }
  }
  async function finishRecording() {
    const r = recordingRef.current
    if (!r) return
    recordingRef.current = null
    setRecording(false)
    if (!r.started) {
      r.mic?.cancel()
      tell('Count-in cancelled.')
      return
    }
    const duration = Math.min(clock.value, r.to ?? Infinity) - r.from,
      p = current.current
    r.down.forEach((n) => (n.duration = Math.max(0.06, duration - n.start)))
    let t = p.tracks.find((x) => x.id === r.track.id) || r.track
    if (!r.mic && !r.notes.length) {
      tell('No notes recorded. Play your MIDI or computer keyboard during recording.')
      return
    }
    try {
      let c: Clip = r.mic
        ? await importAudio(await r.mic.stop(), 'Mic take ' + (t.clips.length + 1), p.bpm, r.from)
        : {
            name: 'Take ' + (t.clips.length + 1),
            id: uid(),
            start: r.from,
            duration: Math.ceil(Math.max(0.25, duration) * 4) / 4,
            notes: r.notes,
          }
      if (r.to !== undefined && c.duration > r.to - r.from) c = sliceClip(c, 0, r.to - r.from, p.bpm)
      if (t.clips.some((x) => x.start < c.start + c.duration && x.start + x.duration > c.start)) {
        t = { ...t, name: (t.name + ' take').slice(0, 128), clips: [], id: uid(), automation: undefined }
        setArm(t.id)
      }
      if (current.current.tracks.some((x) => x.id === t.id))
        modTrack(t, { clips: [...current.current.tracks.find((x) => x.id === t.id)!.clips, c] })
      else patch({ tracks: [...current.current.tracks, { ...t, clips: [c] }] })
      choose(t, c)
      scrollTrack(t.id)
      openPanel(r.mic ? 'Audio' : 'Piano Roll')
    } catch (e) {
      tell(errorText(e))
    }
  }
  async function toggleMidi() {
    if (midiDetach.current) {
      midiDetach.current()
      midiDetach.current = null
      setMidi(null)
      silence()
      return
    }
    try {
      midiDetach.current = await connectMidi((p, v) => ref.current.note(p, v), setMidi)
    } catch (e) {
      tell(errorText(e))
    }
  }
  function silence() {
    ;[...active.current.keys()].forEach((p) => ref.current.note(p, 0))
  }
  async function toggleFollow() {
    if (following.current) {
      following.current = false
      setFollow(false)
      return
    }
    following.current = true
    setFollow(true)
    try {
      await engine.ready(current.current)
    } catch (e) {
      following.current = false
      setFollow(false)
      tell('Could not prepare audio. ' + errorText(e))
    }
  }
  function session(id: string, initial: Project | null, folder = 0) {
    socket.current?.close()
    setRoom(id)
    setStatus('Connecting')
    window.history.replaceState(null, '', '/?studio#room=' + id)
    socket.current = connect(
      id,
      name,
      initial,
      {
        onProject: (p) => {
          if (!initial) {
            resetHistory()
            choose(p.tracks[0], p.tracks[0].clips[0])
            stop(true)
            initial = p
          } else if (current.current !== p) {
            // Preserve independent collaborator edits across local undo/redo.
            const delta = projectDelta(current.current, p)
            if (delta) {
              const h = history.current
              function rebase(items: Project[]) {
                return items.map((item) => applyDelta(item, delta)).filter((item) => item.tracks.length > 0)
              }
              h.past = rebase(h.past)
              h.next = rebase(h.next)
              h.last = undefined
            }
          }
          apply(p, false)
        },
        onPeers: setPeers,
        onStatus: (s) => {
          if (s === 'Access ended') {
            stop(true)
            location.replace('/?access-ended')
            return
          }
          setStatus(s)
          if (s === 'Room not found' || s === 'Sync error' || s === 'Room full') show('share')
        },
        onTransport: (playing, beat, cycle, elapsed) => {
          if (inGrid.current || !following.current || recordingRef.current) return
          if (playing) play(beat, { at: performance.now() - elapsed * 1000, cycle })
          else {
            stop(false, false)
            clock.change(beat)
          }
        },
        onNote: (id, pitch, v) => {
          const t = current.current.tracks.find((x) => x.id === id)
          if (!v) engine.noteOff(id, pitch)
          else if (t) engine.noteOn(t, pitch, v)
        },
      },
      { folder },
    )
  }
  function leave(returnHome = true) {
    const restore = guest.current && returnHome
    guest.current = false
    following.current = false
    setFollow(false)
    socket.current?.close()
    socket.current = null
    setPeers([])
    setRoom('')
    setStatus('')
    window.history.replaceState(null, '', location.pathname + location.search)
    if (restore) {
      setReady(false)
      stop(true)
      persist<Project>(localKey())
        .then((p) => {
          const song = p || demo()
          resetHistory()
          apply(song, false)
          choose(song.tracks[0], song.tracks[0].clips[0])
        })
        .catch(() => tell('Could not restore your local project.'))
        .finally(() => setReady(true))
    }
  }
  function load(p: Project, folder = 0) {
    if (recordingRef.current) {
      tell('Finish recording before opening a different project.')
      return
    }
    if (room) leave(false)
    else if (current.current.tracks.some((t) => t.clips.length))
      saveVersion(current.current, 'Autosave').catch(() =>
        tell('Version storage full. Use Undo to recover the previous project.'),
      )
    setGrid(false)
    setCells({})
    stop(true)
    setArm('')
    setZoom(1)
    edit(p)
    if (home.hosted) {
      guest.current = true
      session(roomId(), p, folder)
    }
    choose(p.tracks[0], p.tracks[0].clips[0])
    show('')
    openPanel('Instrument')
  }
  async function importFile(file: File) {
    show('')
    setBusy('Importing ' + file.name)
    try {
      if (/\.(json|forma)$/i.test(file.name)) {
        load(readProject(await file.text()))
        return
      }
      const p = current.current
      if (/\.midi?$/i.test(file.name)) {
        const { tracks, bpm, beats } = await importMidi(file)
        const empty = p.tracks.every((t) => !t.clips.length)
        if (empty)
          patch({ tracks, bpm: bpm || p.bpm, beats: beats || p.beats, loopEnd: endBeat({ ...p, tracks }) })
        else patch({ tracks: [...p.tracks, ...tracks] })
        choose(tracks[0], tracks[0].clips[0])
        openPanel('Piano Roll')
        scrollTrack(tracks[0].id)
      } else {
        const c = await importAudio(file, file.name, p.bpm, clock.value)
        const t =
          track.instrument === 'audio' &&
          !track.clips.some((x) => x.start < c.start + c.duration && x.start + x.duration > c.start)
            ? track
            : { ...makeTrack('audio', p.tracks.length), name: c.name.slice(0, 24) }
        if (t === track) modTrack(t, { clips: [...t.clips, c] })
        else patch({ tracks: [...current.current.tracks, { ...t, clips: [c] }] })
        choose(t, c)
        openPanel('Audio')
        scrollTrack(t.id)
      }
    } catch (e) {
      tell(errorText(e))
    } finally {
      setBusy('')
    }
  }
  async function saveFile(
    type: 'wav' | 'midi' | 'forma' | 'stems',
    options?: MasterOptions & { rate?: 44100 | 48000; fixed?: boolean },
  ) {
    show('')
    setBusy(type === 'wav' ? 'Bouncing stereo mix…' : 'Preparing download…')
    try {
      const blob =
        type === 'stems'
          ? await (await import('./stems')).stems(project, setBusy)
          : type === 'wav'
            ? await engine.render(options?.fixed ? loopProject(project) : project, {
                ...options,
                onReport: (report) => {
                  const { outputLufs, outputPeakDb, limited } = report
                  if (!Number.isFinite(outputLufs)) tell('The mix is silent or too quiet to measure.')
                  else
                    tell(
                      'WAV · ' +
                        outputLufs.toFixed(1) +
                        ' LUFS · ' +
                        outputPeakDb.toFixed(1) +
                        ' dBTP' +
                        (limited
                          ? ' · Gain capped to protect peaks'
                          : outputPeakDb > 0
                            ? ' · Peaks exceed 0 dB'
                            : ''),
                    )
                },
              })
            : type === 'midi'
              ? exportMidi(project)
              : writeProject(project)
      download(
        blob,
        project.name + (type === 'stems' ? '-stems.zip' : '.' + (type === 'midi' ? 'mid' : type)),
      )
    } catch (e) {
      tell(errorText(e))
    } finally {
      setBusy('')
    }
  }
  function hotkey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      show('')
      if (e.target instanceof HTMLTextAreaElement) e.target.blur()
      return
    }
    if (
      dialog ||
      busy ||
      !ready ||
      (e.target instanceof HTMLInputElement && e.target.type !== 'range') ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement
    )
      return
    const k = e.key.toLowerCase()
    if (e.metaKey || e.ctrlKey) {
      if (k === 'z') {
        e.preventDefault()
        undo(e.shiftKey)
      }
      if (k === 's') {
        e.preventDefault()
        saveFile('forma')
      }
      if (k === 'd') {
        e.preventDefault()
        duplicate()
      }
      if ((k === 'c' || k === 'x') && clip && !window.getSelection()?.toString()) {
        e.preventDefault()
        clipboard.current = clip
        if (k === 'x') remove()
        tell((k === 'x' ? 'Cut ' : 'Copied ') + clip.name)
      }
      if (k === 'v' && clipboard.current) {
        e.preventDefault()
        paste()
      }
      if (k === 'b') {
        e.preventDefault()
        split()
      }
      return
    }
    if (e.code === 'Space') {
      e.preventDefault()
      if (!e.repeat) togglePlay()
      return
    }
    if (k === 'backspace' || k === 'delete') {
      e.preventDefault()
      remove()
    }
    if (k === 'home') {
      e.preventDefault()
      seek(0)
    }
    if (k === '?') show('help')
    if (k === 'b' && !e.repeat) {
      if (sounds) setSounds(null)
      else openSounds()
    }
    if (k === 'm' && !e.repeat) marker()
    if (e.repeat) return
    if (k === 'z') setOct((o) => Math.max(1, o - 1))
    if (k === 'x') setOct((o) => Math.min(6, o + 1))
    if (k === 'r') {
      if (recording) stop()
      else show('record')
    }
    if (keys.includes(k) && k.length === 1 && !e.altKey) {
      const pitch = (octave + 1) * 12 + keys.indexOf(k)
      if (keyNotes.current.has(e.code)) return
      keyNotes.current.set(e.code, pitch)
      note(pitch, 0.82)
    }
  }
  const keyNotes = useRef(new Map<string, number>())
  ref.current = { hotkey, note, stop }
  useEffect(() => {
    const down = (e: KeyboardEvent) => ref.current.hotkey(e)
    const up = (e: KeyboardEvent) => {
      const n = keyNotes.current.get(e.code)
      if (n != null) {
        ref.current.note(n, 0)
        keyNotes.current.delete(e.code)
      }
    }
    const blur = () => {
      keyNotes.current.clear()
      silence()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    const compact = window.matchMedia('(max-width: 979px)')
    const adapt = () => {
      if (compact.matches) {
        setSounds(null)
        setAi(false)
      }
    }
    compact.addEventListener('change', adapt)
    if (room) {
      session(room, null)
      setReady(true)
    } else
      persist<Project>(localKey())
        .then((p) => {
          if (p) {
            clock.change(0)
            current.current = p
            setProject(p)
            choose(p.tracks[0], p.tracks[0].clips[0])
          }
        })
        .catch(() => tell('Local storage unavailable. Export a project copy to save.'))
        .finally(() => {
          setReady(true)
          if (home.hosted) {
            const params = new URLSearchParams(location.search)
            if (params.has('new')) show('new')
            if (params.has('demo')) show('demo')
          }
        })
    return () => {
      compact.removeEventListener('change', adapt)
      socket.current?.close()
      midiDetach.current?.()
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [])
  useEffect(() => {
    if (!ready) return
    if (room) {
      setSaved('Session')
      return
    }
    let valid = true
    const save = () =>
      persist(localKey(), project)
        .then(() => {
          if (valid) setSaved('Saved')
        })
        .catch(() => {
          if (valid) setSaved('Save failed')
        })
    const id = setTimeout(save, 230)
    window.addEventListener('pagehide', save)
    return () => {
      valid = false
      clearTimeout(id)
      window.removeEventListener('pagehide', save)
    }
  }, [ready, project, room])
  return {
    project,
    current,
    track,
    clip,
    sel,
    choose,
    setSel,
    edit,
    patch,
    modTrack,
    modClip,
    undo,
    history: history.current,
    addTrack,
    removeTrack,
    moveTrack,
    duplicateTrack,
    addClip,
    duplicate,
    remove,
    split,
    transpose,
    scrollTrack,
    busy,
    ready,
    toast,
    tell,
    saved,
    importFile,
    fileInput,
    saveFile,
    load,
    blank,
    demo,
    playing,
    loop,
    setLoop,
    metro,
    setMetro,
    stop,
    togglePlay,
    seek,
    beat: () => clock.value,
    midi,
    toggleMidi,
    record,
    recording,
    countIn,
    arm,
    setArm,
    note,
    held,
    octave,
    setOct,
    panel,
    openPanel,
    height,
    setHeight,
    folded,
    setFolded,
    ai,
    setAi,
    sounds,
    setSounds,
    openSounds,
    adopt,
    sampleClip,
    bounce,
    grid,
    setGrid,
    cells,
    launch,
    capture,
    markerId,
    marker,
    tool,
    setTool,
    snap,
    setSnap,
    zoom,
    setZoom,
    dialog,
    show,
    room,
    guest: guest.current,
    follow,
    toggleFollow,
    join: (id: string) => {
      setGrid(false)
      stop(true)
      guest.current = true
      session(id, null)
    },
    share: () => session(roomId(), project),
    leave,
    status,
    peers,
    name,
    setName,
  }
}
export type Studio = ReturnType<typeof useStudio>
