import { loopTo, passLength, resizePass, separateLoops as separate } from './regionLoops'
import { sourceExtent } from './sourceExtent'
import { sayPlace } from './regionFocus'
import { routeSelection } from './routing'
import { makeFolder, shownTracks, stepTrack, tidyFolders } from './folders'
import {
  readPrefs,
  keyIndex,
  chord,
  assigned,
  displayKey,
  drumPitch,
  noteKeys,
  withLayout,
  type Layout,
  type Preferences,
} from './keymap'
import { bundledKit } from './percussion'
import { active as isOrbit, synthPatch } from './orbit/schema'
import { factory } from './orbit/presets'
import { restored } from './master/chain'
import { singing, monkPatch } from './monk/schema'
import { hosted, pluginPatch, type Plugin } from './plugins/schema'
import { findSession, plugins } from './plugins/session'
import { helper } from './plugins/helper'
import { voices } from './monk/presets'
import {
  Controller,
  resolveControl,
  capture as captureControl,
  pitchWheel,
  automated,
  globalControl,
} from './controller'
import { isolate, stemChoices, type StemOptions } from './stemPlan'
import { DeviceSong, deviceURL } from './suite/storage'
import { home, localKey } from './home'
import { loopProject, editRange, type RangeEdit } from './range'
import { type Parameter } from './model'
import { naturalSound, richest } from './studioPatches'
import { createInstrument, instrumentEntries } from './browse'
import { timing, meter, transportBeat } from './conductor'
import {
  type Region,
  type Edits,
  resolve,
  regions,
  selectionOf,
  refOf,
  regionKey,
  keyOf,
  bounds,
  lastBeat,
  placeRegions,
  duplicateRegions,
  pasteRegions,
  smartPasteRegions,
  type ClipboardPasteMode,
  cutAt,
  updateRegions,
  mergeMidi,
  transpose as transposeRows,
  quantize,
} from './regions'
import type { MasterOptions } from './mastering'
import {
  liveProject,
  playCue,
  liveAt,
  launchTime,
  scene,
  sceneList,
  appendScene,
  captureSet,
  barCount,
  type Cells,
  type SetList,
  type Quantum,
  type CaptureOptions,
} from './scenes'
import type { Scene } from './model'
import type { OctaveRequest } from './phraseRequest'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  clamp,
  uid,
  endBeat,
  type Track,
  type Bus,
  type Band,
  type Project,
  type Instrument,
  type Note,
  type Clip,
  type Selection,
} from './model'
import { nearestPlayer } from './players/band'
import { refreshPlayers } from './players/refresh'
import { demo, blank, makeTrack, makePattern } from './music'
import { applyDelta, projectDelta } from './delta'
import { checkpoint, saveVersion } from './library'
import { errorText, readingTime } from './explain'
import { anyFile, type Sorted } from './fileKinds'
import { awayText, importProject, planFiles, prepareFile, sortFiles } from './openFiles'
import { untouched, wholeTakes } from './stemImport/song'
import { setInput } from './recorder/input'
import { looksLikeStems } from './stemImport/names'
import { recordMic, type MicTake } from './recorder/mic'
import { inputSettings } from './recorder/input'
import { takeName } from './recorder/take'
import { safeFilename } from './suite/media'
import { openDraft, saveDraft } from './songDraft'
import { makeSampler } from './samplerVoice'
import { takeDestination } from './takePlacement'
import { MidiTake, recordingLane, placeMidiParts, recoverable } from './midiTake'
import { editSizeError } from './songLimits'
import { engine } from './audio'
import {
  connectMidi,
  importAudio,
  importMidi,
  readProject,
  exportMidi,
  exportMidiParts,
  writeProject,
} from './media'
import { connect, validRoom, roomId } from './sync'
import { pending } from './start/pending'
import { download, sliceClip } from './utils'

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
/** The beat right now, for something that only needs it once. */
export const playhead = () => clock.value
// Only expand the arrangement when a recording reaches its edge.
export const useRecordingExtent = (active: boolean, end: number) =>
  useSyncExternalStore(clock.listen, () =>
    active && clock.value >= end ? end + 16 * (1 + Math.floor((clock.value - end) / 16)) : 0,
  )
export type Panel =
  | 'Instrument'
  | 'Piano Roll'
  | 'Score'
  | 'Mixer'
  | 'EQ'
  | 'Effects'
  | 'Audio'
  | 'Pitch'
  | 'Flex'
  | 'MIDI FX'
  | 'Sampler'
  | 'Pads'
  | 'Player'
  | 'Takes'
export type LibraryPage = 'All' | 'Loops' | 'Samples' | 'Instruments'
export type Dialog =
  | 'elsewhere'
  | 'folder'
  | 'preferences'
  | 'tools'
  | 'position'
  | 'rides'
  | 'orbit'
  | 'monk'
  | 'plugin'
  | 'review'
  | 'copyTracks'
  | 'repair'
  | 'drumHits'
  | 'split'
  | 'stems'
  | 'chords'
  | 'hum'
  | 'voiceNotes'
  | 'release'
  | 'linkVideo'
  | 'shelf'
  | 'mood'
  | 'code'
  | 'library'
  | 'transfer'
  | 'send'
  | 'find'
  | 'house'
  | 'share'
  | 'help'
  | 'add'
  | 'players'
  | 'export'
  | 'master'
  | 'record'
  | 'midi'
  | 'project'
  | 'track'
  | 'clip'
  | 'new'
  | 'demo'
  | 'timing'
  | 'tempoMap'
  | 'harmony'
  | 'versions'
  | 'marker'
  | ''
export type Tool = 'Select' | 'Draw' | 'Split' | 'Erase' | 'Automate' | 'Paint' | 'Play' | 'Mute'
const keys = noteKeys
const initRoom = new URLSearchParams(location.hash.slice(1)).get('room') || ''
export const keyboardNotes = keys
/** Tracks whose notes pick drum sounds. Samplers and synths on a drum track stay melodic. */
export const playsKit = (t: Track) =>
  t.instrument === 'drums' && !t.sampler && t.program === undefined && !isOrbit(t)
const browserKey = 'forma:music:sounds'
function browserClosed() {
  try {
    return localStorage.getItem(browserKey) === 'closed'
  } catch {
    return false
  }
}
export function useStudio() {
  const prefsKey = 'forma:preferences:v1:' + localKey()
  const [prefs, setPrefs] = useState(() => readPrefs(prefsKey))
  const device = useRef<DeviceSong | null>(null)
  function restoreDraft(id?: string | null) {
    if (home.hosted) return openDraft(localKey())
    const slot = (device.current = new DeviceSong(0, true))
    return slot.open(id)
  }
  // A song made on the start screen opens straight away. Nothing else is loaded or saved first.
  // React may draw this screen twice before showing it, so drawing only looks at
  // what is waiting. It is cleared once the screen is up.
  const [fresh] = useState(() => pending.song)
  const [project, setProject] = useState(() => fresh?.project || demo())
  const [sent] = useState(() => pending.stems)
  useEffect(() => {
    pending.song = pending.stems = undefined
  }, [])
  const current = useRef(project)
  const [sel, setSel] = useState<Selection>(() => ({
    trackId: project.tracks[0].id,
    clipId: project.tracks[0].clips[0]?.id,
  }))
  const [loadError, failBoot] = useState('')
  const [ready, setReady] = useState(false),
    [saved, setSaved] = useState('Loading'),
    [retry, setRetry] = useState(0)
  // Loads can finish in a later render, after an import or transfer decodes.
  const latestSave = useRef(saved)
  latestSave.current = saved
  const [mixTarget, targetMix] = useState('')
  const [panel, setPanel] = useState<Panel>('Instrument'),
    [height, setHeight] = useState(0)
  const [folded, setFolded] = useState(window.innerHeight < 500)
  const [monitor, displayPicture] = useState(false)
  const [relink, setRelink] = useState(0)
  const [ai, showAssistant] = useState(false)
  const previewOctave = useRef<((request: OctaveRequest) => string) | null>(null)
  const [sounds, setSounds] = useState<{ tab: LibraryPage; search: string } | null>(
    window.innerWidth >= 980 && !browserClosed() ? { tab: 'All', search: '' } : null,
  )
  // Someone who closes the sound browser to get more room keeps it closed.
  useEffect(() => {
    if (window.innerWidth < 980 || (!sounds && (ai || monitor))) return
    try {
      localStorage.setItem(browserKey, sounds ? 'open' : 'closed')
    } catch {}
  }, [sounds, ai, monitor])
  const [grid, showGrid] = useState(false)
  const inGrid = useRef(false)
  const [setList, showSet] = useState<SetList>([])
  const [quantum, setQuantum] = useState<Quantum>('Bar')
  const [played, rememberBeats] = useState(0)
  const live = useRef<SetList>([])
  const oldBeat = useRef(0)
  function storeSet(next: SetList, reset = false) {
    live.current = next
    showSet(next)
    if (reset) rememberBeats(0)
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
      if (!live.current.length) {
        const p = current.current
        storeSet(playCue(p, [], scene(p, 0), 0, true, sceneList(p)[0]), true)
      }
    }
    clock.change(value ? 0 : oldBeat.current)
    inGrid.current = value
    showGrid(value)
  }
  function launch(next: Cells, whole = true, source?: Scene) {
    const p = current.current
    if (!inGrid.current) return
    try {
      if (!running.current) {
        const choices = whole ? next : { ...liveAt(p, live.current, clock.value), ...next }
        if (!Object.values(choices).some((c) => c.clip) && !source?.follow) {
          storeSet([], true)
          return
        }
        storeSet(playCue(p, [], choices, 0, true, source), true)
        void play(0)
        return
      }
      const at = launchTime(p, engine.position(), quantum)
      storeSet(playCue(p, live.current, next, at, whole, source))
    } catch (e) {
      tell(errorText(e))
    }
  }
  function launchScene(index: number) {
    const p = current.current,
      source = sceneList(p)[index]
    if (!source || !inGrid.current) return
    launch(scene(p, index), true, source)
  }
  function commitSet(next: Project) {
    setGrid(false)
    edit(next)
    setLoop(true)
    seek(next.loopStart)
    setZoom(1)
  }
  function capture(bars: number) {
    try {
      const p = current.current,
        cells = liveAt(p, live.current, clock.value, true)
      const ids = new Set(Object.values(cells).map((c) => c.origin))
      const title = ids.size === 1 ? sceneList(p).find((s) => ids.has(s.id)) : undefined
      const next = appendScene(p, cells, bars, title)
      commitSet(next)
      tell('Appended ' + bars + ' bars to the arrangement.')
    } catch (e) {
      tell(errorText(e))
    }
  }
  function keepSet(options: CaptureOptions) {
    const next = captureSet(current.current, live.current, options)
    commitSet(next)
    tell('Live take added to the arrangement. The new section is looped.')
  }
  const [markerId, setMarkerId] = useState('')
  function showPicture(open = true) {
    if (open) {
      setSounds(null)
      showAssistant(false)
    }
    displayPicture(open)
  }
  function setAi(open: boolean) {
    if (open) displayPicture(false)
    showAssistant(open)
    if (open) setSounds(null)
  }
  function openSounds(tab: LibraryPage = 'All', search = '') {
    showAssistant(false)
    displayPicture(false)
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
        orbit: t.orbit,
        monk: t.monk,
        plugin: t.plugin,
        macroX: t.macroX,
        macroY: t.macroY,
        program: t.program,
        sampler: t.sampler,
        zones: t.zones,
        articulation: t.articulation,
        pads: t.pads,
        kitName: t.kitName,
        mapping: t.mapping,
      }
      modTrack(track, next)
      choose(next, clip)
      tell('Changed instrument to ' + t.name)
    } else {
      if (!patch({ tracks: [...p.tracks, t] })) return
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
      const capture = stemChoices(p).find((row) => row.tap === t.id)!
      const rendered = await engine.render(isolate(p, capture), { bits: 24, capture, preFader: true })
      const c = await importAudio(rendered, t.name + ' bounce', p, 0)
      if (p !== current.current) {
        tell('The arrangement changed. Bounce again to include the latest edits.')
        return
      }
      const next: Track = {
        ...makeTrack('audio', p.tracks.length),
        name: c.name,
        solo: t.solo,
        folder: t.folder,
        clips: [{ ...c, gain: 1.25 }], // Newly imported audio has a 0.8 input trim.
        volume: t.volume,
        output: t.output,
        sends: t.sends,
        reverb: t.reverb,
        delay: t.delay,
        curves: t.curves ? { reverb: t.curves.reverb, delay: t.curves.delay } : undefined,
        cutoff: 24000,
        resonance: 0,
      }
      const tracks = p.tracks.flatMap((x) =>
        x.id === t.id ? [{ ...t, mute: true, solo: false }, next] : [x],
      )
      if (!patch({ tracks })) return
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
  const freezing = useSyncExternalStore(engine.watchFreezing, engine.freezingTrack)
  useEffect(() => {
    engine.onFreezeError = (t, reason) => tell(t.name + ' plays live for now. ' + reason)
    return () => void (engine.onFreezeError = undefined)
  }, [])
  function freeze(t: Track) {
    if (!t.frozen && !t.clips.length) return
    if (!modTrack(t, { frozen: t.frozen ? undefined : true })) return
    tell(
      t.frozen
        ? t.name + ' is playing live again.'
        : t.name + ' is frozen. It plays from a recording that updates when you edit the track.',
    )
  }
  const [stepping, setStepping] = useState(false)
  /** Set while the piano roll is open for step recording. */
  const stepNote = useRef<((pitch: number, velocity: number) => void) | null>(null)
  const [tool, setTool] = useState<Tool>('Select')
  const [dialog, show] = useState<Dialog>('')
  const [toast, setToast] = useState('')
  const timer = useRef(0)
  const noteClipboard = useRef<Note[]>([])
  const clipboard = useRef<Region[]>([])
  const [playing, setPlaying] = useState(false),
    [loop, setLoop] = useState(prefs.cycle),
    [metro, setMetro] = useState(prefs.metro)
  const [octave, setOct] = useState(prefs.octave)
  const [snap, setSnap] = useState(prefs.snap),
    [zoom, setScale] = useState(prefs.zoom)
  /** How far this song can be zoomed in. The timeline measures it. */
  const zoomLimit = useRef(6)
  function setZoom(next: number | ((zoom: number) => number)) {
    setScale((z) => clamp(typeof next === 'number' ? next : next(z), 1, zoomLimit.current))
  }
  const guest = useRef(validRoom(initRoom))
  const [room, setRoom] = useState(validRoom(initRoom) ? initRoom : '')
  const [name, setName] = useState(
    home.hosted ? home.user : 'Producer ' + Math.floor(10 + Math.random() * 90),
  )
  const [peers, setPeers] = useState<string[]>([]),
    [status, setStatus] = useState('')
  const [liveNotes, setLiveNotes] = useState(false)
  const following = useRef(false)
  const [follow, setFollow] = useState(false)
  const socket = useRef<ReturnType<typeof connect> | null>(null)
  const [midi, setMidi] = useState<string[] | null>(null)
  const [controller] = useState(() => new Controller('forma:midi:' + localKey()))
  const bent = useRef(new Set<string>())
  const midiDetach = useRef<(() => void) | null>(null)
  const [busy, setBusy] = useState('')
  const exporting = useRef<AbortController | null>(null)
  const [held, setHeld] = useState<number[]>([])
  const active = useRef(new Map<number, Track>())
  const [recording, setRecording] = useState(false)
  const [midiPreview, setMidiPreview] = useState<ReturnType<MidiTake['preview']> | null>(null)
  const [unplaced, setUnplaced] = useState<
    ({ reason: string } & ({ audio: Blob } | { midi: () => Blob })) | null
  >(null)
  // A take is still in memory until it has reached the song or the user
  // has finished with its recovery copy, even if the project says Saved.
  const finishing = useRef(false)
  useEffect(() => {
    if (!recording && !finishing.current && !unplaced) return
    function guard(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [recording, unplaced, busy])
  const [countIn, setCountIn] = useState(0)
  const preparing = useRef(false)
  const [arm, setArm] = useState('')
  const [renaming, setRenaming] = useState('')
  const recordingRef = useRef<null | {
    take: MidiTake
    from: number
    to?: number
    preRoll: number
    started: boolean
    /** Seconds between the song and what the player hears of it. */
    late: number
    /** When the take began, on the engine's clock. */
    began: number
    mic?: MicTake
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
  const now = useRef({ track, loop, metro, room, snap, dialog })
  now.current = { track, loop, metro, room, snap, dialog }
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
    timer.current = window.setTimeout(() => setToast(''), readingTime(msg))
  }
  function choose(t: Track, c?: Clip) {
    const r = recordingRef.current
    if (r && !r.mic && t.instrument !== 'audio' && t.id !== r.take.lane.track.id) {
      r.take.select(t)
      setArm(t.id)
      if (r.started) setMidiPreview(r.take.preview())
    }
    focusTrack(t, c)
  }
  // Mixer settings need a visual target without changing the recording destination.
  function focusTrack(t: Track, c?: Clip) {
    targetMix('')
    setSel({ trackId: t.id, clipId: c?.id })
    if (c?.audio || (!c && t.instrument === 'audio'))
      setPanel((p) =>
        ['Instrument', 'Piano Roll', 'Score', 'MIDI FX', 'Sampler', 'Pads', 'Player'].includes(p) ? 'Audio' : p,
      )
    else
      setPanel((p) =>
        p === 'Audio' ||
        p === 'Pitch' ||
        p === 'Takes' ||
        p === 'Flex' ||
        (p === 'Player' && !c?.player) ||
        (p === 'Sampler' && !t.sampler) ||
        (p === 'Pads' && t.instrument !== 'drums')
          ? t.sampler
            ? 'Sampler'
            : 'Instrument'
          : p,
      )
  }
  const mixBus = project.buses?.find((b) => '@bus:' + b.id === mixTarget)
  const masterTarget = mixTarget === '@master'
  const channelKey = masterTarget || mixBus ? mixTarget : track.id
  const channelName = masterTarget ? 'Master' : mixBus?.name || track.name
  function modBus(bus: Bus, patchData: Partial<Bus>, group?: string) {
    patch({ buses: current.current.buses?.map((b) => (b.id === bus.id ? { ...b, ...patchData } : b)) }, group)
  }
  function updateEQ(eq?: Band[], group?: string) {
    if (masterTarget) patch({ eq }, group)
    else if (mixBus) modBus(mixBus, { eq }, group)
    else modTrack(track, { eq }, group)
  }
  function openPanel(p: Panel) {
    if ((p === 'Mixer' || p === 'EQ' || p === 'Pads' || p === 'Score') && !height)
      setHeight(Math.max(301, Math.min(410, window.innerHeight * 0.42)))
    else if (['Player', 'Pitch', 'Effects', 'Sampler', 'Takes', 'MIDI FX', 'Flex'].includes(p) && !height)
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
    // Center the old strip before a change to drums can reuse it or Undo can
    // restore its ID. A deleted lane with notes can still become a saved part.
    for (const id of bent.current) {
      if (bendTrack(p, id)) continue
      centerBend(id, true)
    }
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
        () => tell('Forma couldn’t reach the others. Use File → Download project to keep a copy before you leave.'),
      )
    }
    if (running.current && !inGrid.current) engine.load(p).catch(() => tell('One of this song’s sounds couldn’t be loaded. Check your connection, then press Play again.'))
  }
  function edit(p: Project, group?: string) {
    if (current.current === p) return true
    const previous = current.current
    p = restored(tidyFolders(refreshPlayers(p, previous)), previous)
    const reason = editSizeError(previous.tracks, p.tracks)
    if (reason) {
      tell(reason)
      return false
    }
    // When a full-song loop grows, keep newly recorded or imported bars audible.
    if (p.tracks !== previous.tracks && p.loopStart === 0 && p.loopEnd === previous.loopEnd) {
      const last = (x: Project) =>
        Math.max(0, ...x.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)))
      const old = last(previous),
        end = last(p)
      if (old <= p.loopEnd && end > p.loopEnd) p = { ...p, loopEnd: Math.min(32768, meter(p).ceil(end)) }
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
    return true
  }
  function undo(redo = false) {
    const h = history.current,
      stack = redo ? h.next : h.past,
      p = stack.at(-1)
    if (!p) return
    // A collaborator may have filled the last slot since the original edit.
    // Check the rebased project before consuming this Undo or Redo entry.
    const reason = editSizeError(current.current.tracks, p.tracks)
    if (reason) {
      tell((redo ? 'Cannot redo. ' : 'Cannot undo. ') + reason)
      return
    }
    stack.pop()
    ;(redo ? h.past : h.next).push(current.current)
    h.last = undefined
    apply(p)
    if (!p.tracks.some((x) => x.id === sel.trackId)) {
      const t = p.tracks[0]
      choose(t, t.clips[0])
    }
  }
  function patch(v: Partial<Project>, group?: string) {
    return edit({ ...current.current, ...v }, group)
  }
  /** Change the whole song at once. The change can refuse with a message. */
  function rework(change: (p: Project) => Project, group?: string) {
    try {
      return edit(change(current.current), group)
    } catch (e) {
      tell(errorText(e))
      return false
    }
  }
  function modTrack(t: Track, v: Partial<Track>, group?: string) {
    return patch({ tracks: current.current.tracks.map((x) => (x.id === t.id ? { ...x, ...v } : x)) }, group)
  }
  function modClip(t: Track, c: Clip, v: Partial<Clip>, group?: string) {
    const target = current.current.tracks.find((x) => x.id === t.id)
    if (!target || !target.clips.some((x) => x.id === c.id)) return false
    return modTrack(target, { clips: target.clips.map((x) => (x.id === c.id ? { ...x, ...v } : x)) }, group)
  }
  function separateLoops(t: Track, c: Clip) {
    const p = current.current
    const live = p.tracks.find((x) => x.id === t.id)
    if (!live) return false
    const clips = live.clips.flatMap((x) => (x.id === c.id ? separate(x, p.bpm) : x))
    return modTrack(live, { clips })
  }
  function openRides() {
    if (recordingRef.current || preparing.current) {
      tell('Finish recording before writing automation.')
      return
    }
    if (inGrid.current) {
      tell('Switch to Arrange to write automation.')
      return
    }
    stop(false, false)
    show('rides')
  }
  function orbit(newTrack = false, pattern = false) {
    const p = current.current,
      sound = factory[0].preset
    if (!newTrack && isOrbit(track)) {
      show('orbit')
      return
    }
    if (newTrack || track.instrument === 'audio' || track.instrument === 'drums') {
      if (p.tracks.length >= 128) {
        tell('A project can have up to 128 tracks.')
        return
      }
      const base = makeTrack('lead', p.tracks.length)
      const t = {
        ...base,
        name: 'Orbit',
        ...synthPatch(base, sound),
        detune: 0,
        drive: 0,
        reverb: 0.11,
        delay: 0.04,
      }
      if (pattern) t.clips = [makePattern(t, p, meter(p).floor(clock.value), 4)]
      adopt(t)
    } else {
      modTrack(track, synthPatch(track, sound))
      openPanel('Instrument')
    }
    show('orbit')
  }
  function monk(newTrack = false, pattern = false) {
    const p = current.current,
      sound = voices[0].preset
    if (!newTrack && singing(track)) {
      show('monk')
      return
    }
    if (newTrack || track.instrument === 'audio' || track.instrument === 'drums') {
      if (p.tracks.length >= 128) {
        tell('A project can have up to 128 tracks.')
        return
      }
      const base = makeTrack('lead', p.tracks.length)
      const t = {
        ...base,
        name: 'MonkSynth',
        ...monkPatch(base, sound),
        reverb: 0.14,
        delay: 0,
      }
      if (pattern) t.clips = [makePattern(t, p, meter(p).floor(clock.value), 4)]
      adopt(t)
    } else {
      modTrack(track, monkPatch(track, sound))
      openPanel('Instrument')
    }
    show('monk')
  }
  // Plugins installed on the computer, played through the Forma Plugins app.
  const [pluginFor, setPluginFor] = useState({ fresh: false, pattern: false })
  function plugin(newTrack = false, pattern = false) {
    const fresh = newTrack || track.instrument === 'audio' || track.instrument === 'drums'
    setPluginFor({ fresh, pattern })
    helper.resume()
    show('plugin')
  }
  function hostPlugin(picked: Plugin) {
    const p = current.current
    if (pluginFor.fresh) {
      if (p.tracks.length >= 128) {
        tell('A project can have up to 128 tracks.')
        return
      }
      const base = makeTrack('lead', p.tracks.length)
      const t = { ...base, ...pluginPatch(base, picked), name: picked.name, reverb: 0, delay: 0 }
      if (pluginFor.pattern) t.clips = [makePattern(t, p, meter(p).floor(clock.value), 4)]
      adopt(t)
      setPluginFor({ fresh: false, pattern: false })
      void showPlugin(t)
    } else {
      modTrack(track, pluginPatch(track, picked))
      openPanel('Instrument')
      void showPlugin(track)
    }
  }
  /** Open a plugin's own window, starting the plugin first if it has to. */
  async function showPlugin(t: Track) {
    try {
      helper.resume()
      await engine.ready(current.current)
      const session = findSession(t.id)
      if (session?.state.status === 'stopped' || session?.state.status === 'failed') await session.retry()
      session?.showWindow(true)
    } catch (e) {
      tell(errorText(e))
    }
  }
  useEffect(() => {
    plugins.onProblem = tell
    plugins.onSettings = (id, settings) => {
      const t = current.current.tracks.find((x) => x.id === id)
      if (t?.plugin && hosted(t) && t.plugin.settings !== settings)
        modTrack(t, { plugin: { ...t.plugin, settings } }, 'plugin:' + id)
    }
    return () => {
      plugins.onProblem = undefined
      plugins.onSettings = undefined
    }
  })
  const usesPlugins = project.tracks.some(hosted)
  useEffect(() => {
    if (usesPlugins) helper.resume()
  }, [usesPlugins])
  // Track headers picked with Shift or Command, on top of the current track.
  const [marks, setMarks] = useState<string[]>([])
  const marked = useMemo(() => {
    const list = marks.filter((id) => project.tracks.some((t) => t.id === id))
    return list.length > 1 && list.includes(track.id) ? list : []
  }, [marks, project.tracks, track.id])
  function markTrack(t: Track, range: boolean) {
    const before = marked.length ? marked : [track.id]
    if (range) {
      const ids = shownTracks(current.current).map((x) => x.id)
      const [a, b] = [ids.indexOf(track.id), ids.indexOf(t.id)].sort((x, y) => x - y)
      setMarks(a < 0 ? [track.id, t.id] : ids.slice(a, b + 1))
    } else if (before.includes(t.id)) {
      const rest = before.filter((id) => id !== t.id)
      setMarks(rest)
      const next = t.id === track.id && project.tracks.find((x) => x.id === rest[0])
      if (next) choose(next, next.clips[0])
    } else setMarks([...before, t.id])
  }
  /** The tracks a folder is made from: marked headers, then selected regions, then this track. */
  function pickedTracks() {
    if (marked.length) return marked
    const rows = new Set(selected.map((r) => r.track.id))
    return rows.size > 1 ? [...rows] : [track.id]
  }
  function folderTracks(mixed = false, ids = pickedTracks()) {
    if (!rework((p) => makeFolder(p, ids, mixed))) return
    setMarks([])
    tell(
      ids.length === 1
        ? 'Folder made. Drag more tracks onto it to add them.'
        : ids.length + ' tracks are in a folder. Click its arrow to close it.',
    )
  }
  // Opening a folder changes the view, so it is saved but is not an undo step.
  function toggleFolder(f: { id: string }) {
    const p = current.current
    apply({ ...p, folders: p.folders?.map((x) => (x.id === f.id ? { ...x, closed: !x.closed } : x)) })
  }
  const [insertEditor, focusInsert] = useState({ track: '', id: '' })
  function addTrack(i: Instrument, pattern = false, program?: number) {
    const p = current.current,
      t =
        program === undefined
          ? makeTrack(i, p.tracks.length)
          : createInstrument(
              instrumentEntries.find((e) => e.patch === program)!,
              p.tracks.length,
            )
    if (i === 'guitar') Object.assign(t, naturalSound(richest(25)), { program: richest(25) })
    if (i === 'piano' && program === undefined) {
      t.program = 4
      t.name = 'Electric Piano'
    }
    if (i === 'drums') Object.assign(t, bundledKit())
    if (pattern && i !== 'audio') t.clips = [makePattern(t, p, meter(p).floor(clock.value), 4)]
    if (!patch({ tracks: [...p.tracks, t] })) return
    choose(t, t.clips[0])
    openPanel(i === 'audio' ? 'Audio' : i === 'drums' ? (pattern ? 'Piano Roll' : 'Pads') : 'Instrument')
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
  function removeTracks(ids: string[]) {
    const tracks = project.tracks
      .filter((x) => !ids.includes(x.id))
      .map((x) => (x.duck && ids.includes(x.duck.source) ? { ...x, duck: undefined } : x))
    if (!tracks.length) tracks.push(makeTrack('lead'))
    patch({ tracks })
    choose(tracks[0])
    show('')
  }
  function moveTrack(t: Track, delta: number) {
    rework((p) => stepTrack(p, t, delta < 0 ? -1 : 1))
    scrollTrack(t.id)
  }
  function duplicateTrack(t: Track) {
    const copy = { ...t, id: uid(), name: t.name + ' copy', clips: t.clips.map((c) => ({ ...c, id: uid() })) }
    if (!patch({ tracks: [...project.tracks, copy] })) return
    choose(copy, copy.clips[0])
    scrollTrack(copy.id)
    show('')
  }
  function paintRegion(t: Track, beat: number) {
    if (!clip) {
      tell('Click a region to pick a pattern first.')
      return
    }
    try {
      applyRegions(pasteRegions(project, [{ track, clip }], t, beat))
    } catch (e) {
      tell(errorText(e))
    }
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
        meter(project).beatAt(meter(project).barsAt(start) + bars) - start,
        ...t.clips.filter((c) => c.start > start).map((c) => c.start - start),
      )
    const c = pattern
      ? makePattern(t, project, start, bars)
      : { id: uid(), name: t.name, start, duration, notes: [], player: nearestPlayer(t, start) }
    if (!modTrack(t, { clips: [...t.clips, c] })) return
    choose(t, c)
    openPanel(c.player ? 'Player' : 'Piano Roll')
  }
  const selected = useMemo(() => resolve(project, sel), [project, sel])
  const selectedKeys = useMemo(() => new Set(selected.map(regionKey)), [selected])
  const [multi, selectMode] = useState(false)
  const [lane, setLane] = useState<Parameter>('volume')
  function markRegions(rows: Region[]) {
    const r = rows[0]
    if (r) choose(r.track, r.clip)
    setSel(selectionOf(rows.map(refOf), track.id))
  }
  function selectRegions(scope: 'all' | 'track' | 'loop' | 'none') {
    const rows = regions(current.current).filter(
      ({ track: t, clip: c }) =>
        scope === 'all' ||
        (scope === 'track'
          ? t.id === track.id
          : scope === 'loop' && c.start < current.current.loopEnd && lastBeat(c) > current.current.loopStart),
    )
    markRegions(rows)
    if (!rows.length && scope !== 'none') tell('No regions in this selection.')
  }
  function toggleRegion(t: Track, c: Clip) {
    const key = keyOf(t.id, c.id)
    markRegions(
      selectedKeys.has(key)
        ? selected.filter((r) => regionKey(r) !== key)
        : [{ track: t, clip: c }, ...selected],
    )
  }
  function applyRegions(result: Edits, group?: string) {
    if (!edit(result.project, group)) return
    setSel(selectionOf(result.selection, track.id))
  }
  function duplicate() {
    if (!selected.length) return
    try {
      applyRegions(duplicateRegions(current.current, selected))
    } catch (e) {
      tell(errorText(e))
    }
  }
  function copySelection(cut = false) {
    if (!selected.length) return
    clipboard.current = selected
    if (cut) remove()
    tell(
      (cut ? 'Cut ' : 'Copied ') +
        (selected.length === 1 ? selected[0].clip.name : selected.length + ' regions'),
    )
  }
  function paste(mode: ClipboardPasteMode = 'trim-tails') {
    if (!clipboard.current.length) return
    try {
      const result = smartPasteRegions(current.current, clipboard.current, track, clock.value, snap, mode)
      if (!edit(result.project)) return
      setSel(selectionOf(result.selection, track.id))
      if (result.trimmed) {
        const count = result.trimmed === 1 ? '1 audio tail' : result.trimmed + ' audio tails'
        tell('Trimmed ' + count + '. Undo restores the original clips.')
      } else if (result.moved) tell('Pasted at the next available position.')
    } catch (e) {
      tell(errorText(e))
    }
  }
  function remove(t?: Track, c?: Clip) {
    const rows = t && c ? [{ track: t, clip: c }] : selected
    if (!rows.length) return
    edit(updateRegions(current.current, rows, () => null))
    choose(t || track)
  }
  function split(t?: Track, c?: Clip, at = clock.value) {
    const rows = t && c ? [{ track: t, clip: c }] : selected
    const v = cutAt(current.current, rows, at)
    if (v === current.current) tell('Place the playhead inside a selected region to split it.')
    else edit(v)
  }
  function transpose(amount: number) {
    if (!selected.length) return
    edit(transposeRows(current.current, selected, amount), 'transpose-' + [...selectedKeys].join(','))
  }
  function muteRegions() {
    const muted = selected.some((r) => !r.clip.muted)
    edit(updateRegions(current.current, selected, (c) => ({ ...c, muted })))
  }
  /** Loop each selected region up to the next one, as Logic's L key does, or stop looping it. */
  function loopRegions() {
    if (!selected.length) return tell('Select a region to loop.')
    const p = current.current
    const looped = selected.every((r) => r.clip.loop)
    const end = endBeat(p)
    const next = updateRegions(p, selected, (c, t) => {
      if (looped) return c.loop ? { ...c, duration: c.loop, loop: undefined } : c
      if (c.loop) return c
      const stop = c.start + c.duration
      const wall = Math.min(
        ...t.clips.filter((x) => x.id !== c.id && x.start >= stop - 1e-6).map((x) => x.start),
        // The last region of the song has nothing to reach, so repeat it once.
        end > stop + 1e-6 ? end : stop + c.duration,
      )
      return wall > stop + 1e-6 ? loopTo(c, wall - c.start) : c
    })
    if (next === p) tell('There is no room to loop before the next region.')
    else edit(next)
  }
  const chosen = () => selected.map((r) => ({ track: r.track.id, clip: r.clip.id }))
  /** Make the selected clips longer or shorter by grid steps, as dragging their end does. */
  async function stretch(step: number) {
    const rows = chosen(),
      group = 'length-' + [...selectedKeys].join(',')
    const least = Math.max(0.0625, snap)
    let stuck = false
    for (const row of rows) {
      const find = () => {
        const track = current.current.tracks.find((t) => t.id === row.track)
        const clip = track?.clips.find((c) => c.id === row.clip)
        return track && clip && { track, clip }
      }
      let found = find()
      if (!found) continue
      let limit = 32768 - found.clip.start,
        grow: ((length: number) => Partial<Clip>) | undefined
      if (found.clip.audio && step > 0) {
        try {
          const extent = await sourceExtent(current.current, found.clip)
          grow = extent.grow
          limit = passLength(found.clip) + extent.room
        } catch {
          tell('Could not read this recording to make it longer.')
          continue
        }
        found = find()
        if (!found) continue
      }
      const pass = passLength(found.clip)
      const length = Math.min(limit, Math.max(Math.min(pass, least), pass + step * snap))
      if (Math.abs(length - pass) < 1e-6) {
        stuck ||= step > 0
        continue
      }
      modClip(
        found.track,
        found.clip,
        { ...resizePass(found.clip, length, current.current.bpm), ...(grow ? grow(length) : {}) },
        group,
      )
    }
    if (stuck) tell('That is all of this recording.')
    else sayPlace(current.current, rows)
  }
  function nudge(step: number) {
    if (!selected.length) return
    try {
      applyRegions(
        placeRegions(current.current, selected, step * snap),
        'nudge-' + [...selectedKeys].join(','),
      )
      sayPlace(current.current, chosen())
    } catch (e) {
      tell(errorText(e))
    }
  }
  function quantizeRegions(strength = 1) {
    const amount = snap === 0.01 ? 0.25 : snap
    edit(quantize(current.current, selected, amount, strength))
    tell('Aligned MIDI to 1/' + 4 / amount + ' notes at ' + Math.round(strength * 100) + '% strength.')
  }
  function joinRegions() {
    try {
      applyRegions(mergeMidi(current.current, selected))
    } catch (e) {
      tell(errorText(e))
    }
  }
  function cycleSelection() {
    if (!selected.length) return
    const { start, end } = bounds(selected)
    if (end > 32768 || end - start < 0.01) {
      tell('Selection is outside the loop range.')
      return
    }
    patch({ loopStart: start, loopEnd: end })
    setLoop(true)
    seek(start)
  }
  function section(op: RangeEdit) {
    if (recordingRef.current) {
      tell('Finish recording before editing a section.')
      return
    }
    try {
      const next = editRange(current.current, op)
      if (!edit(next)) return
      const rows = regions(next).filter(({ clip: c }) => c.start >= next.loopStart && c.start < next.loopEnd)
      markRegions(op === 'duplicate' || op === 'split' ? rows : [])
      setLoop(true)
      seek(next.loopStart)
      tell(
        {
          split: 'Split at loop edges',
          duplicate: 'Repeated the section',
          remove: 'Removed time across all tracks',
          lift: 'Cleared the range',
          insert: 'Inserted silence',
        }[op] + ' · Undo to revert',
      )
    } catch (e) {
      tell(errorText(e))
    }
  }

  function seek(v: number) {
    if (recordingRef.current) return
    if (inGrid.current) {
      if (running.current) stop()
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
    if (running.current) {
      clock.change(engine.position())
      if (inGrid.current) rememberBeats(clock.value)
    }
    running.current = false
    engine.stop()
    setPlaying(false)
    setCountIn(0)
    const wasRecording = !!recordingRef.current
    if (wasRecording) finishRecording()
    // Finalize held notes before clearing the local keyboard. A partner's
    // transport cue must not interrupt an independent local performance.
    if (broadcast && (rewind || wasRecording)) {
      keyNotes.current.clear()
      silence()
    }
    if (rewind) {
      clock.change(0)
    }
    if (relay) socket.current?.transport(false, clock.value, now.current.loop)
  }
  async function play(from = clock.value, followEvent?: { at: number; cycle: boolean }) {
    const token = ++lastPlayback.current
    try {
      if (!recordingRef.current)
        await engine.ready(inGrid.current ? liveProject(current.current, live.current) : current.current)
      if (token !== lastPlayback.current) return
      const p = inGrid.current ? liveProject(current.current, live.current) : current.current
      if (followEvent) {
        from = transportBeat(p, from, (performance.now() - followEvent.at) / 1000, followEvent.cycle)
        setLoop(followEvent.cycle)
      }
      if (from >= (inGrid.current ? p.loopEnd : endBeat(p)) && !recordingRef.current && !followEvent) from = 0
      engine.play(
        p,
        from,
        !inGrid.current && (followEvent?.cycle ?? now.current.loop) && !recordingRef.current,
        now.current.metro,
        recordingRef.current?.preRoll,
      )
      const session = recordingRef.current
      if (session) {
        const begin = () => {
          if (recordingRef.current !== session || lastPlayback.current !== token) return
          const lead = engine.leadTime()
          if (session.preRoll && lead > 0.005) {
            setTimeout(begin, Math.max(5, (lead - 0.003) * 1000))
            return
          }
          try {
            session.mic?.start()
            session.late = engine.delay()
            session.began = engine.began
            session.started = true
            if (!session.mic) {
              setMidiPreview(session.take.preview())
              scrollTrack(session.take.lane.laneId)
            }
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
        if (r?.preRoll)
          setCountIn(
            Math.min(
              r.preRoll,
              Math.ceil((engine.leadTime() * timing(p).tempo(r.from)) / (60 * meter(p).at(r.from).tick)),
            ),
          )
        if (r?.to !== undefined && pos >= r.to) {
          ref.current.stop()
          clock.change(r.to)
          return
        }
        if (inGrid.current && pos >= meter(current.current).start(barCount)) {
          ref.current.stop()
          clock.change(0)
          rememberBeats(meter(current.current).start(barCount))
          tell('64 bars played. Open Keep take to save the performance.')
          return
        }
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
      tell('Sound couldn’t start. ' + errorText(e))
      recordingRef.current?.mic?.cancel()
      recordingRef.current = null
      setMidiPreview(null)
      setRecording(false)
    }
  }
  function togglePlay() {
    if (running.current) stop()
    else if (inGrid.current && !live.current.length) launchScene(0)
    else play()
  }
  useEffect(() => {
    const p = grid ? liveProject(project, setList) : project
    engine.update(p, !grid && loop && !recordingRef.current, metro)
    if (grid && running.current) engine.load(p).catch(() => tell('One of this song’s sounds couldn’t be loaded. Check your connection, then try again.'))
  }, [project, loop, metro, grid, setList])
  function note(pitch: number, velocity: number) {
    const r = recordingRef.current
    const on = velocity > 0
    if (on && active.current.has(pitch)) note(pitch, 0)
    const t = on ? r?.take.lane.track || now.current.track : active.current.get(pitch)
    if (!t || t.instrument === 'audio') return
    if (on) {
      active.current.set(pitch, t)
      engine.noteOn(t, pitch, velocity)
    } else {
      active.current.delete(pitch)
      engine.noteOff(t.id, pitch)
    }
    socket.current?.note(t.id, pitch, velocity)
    // A note held while playback starts still has to end.
    if (!on || (!r && !running.current)) stepNote.current?.(pitch, velocity)
    setHeld([...active.current.keys()])
    if (r?.started && !r.mic) {
      const rel = Math.max(0, engine.heard(t.id) - r.from)
      if (on) r.take.press(pitch, velocity, rel)
      else if (r.take.release(pitch, rel)) setMidiPreview(r.take.preview())
    }
  }
  // Play a macro by hand. While a take is recording, the move is kept with its
  // notes, exactly like a mapped MIDI knob.
  function express(key: 'macroX' | 'macroY', value: number) {
    const r = recordingRef.current,
      lane = r?.take.lane
    const t = lane?.track || now.current.track
    engine.control(t, key, value)
    if (r?.started && !r.mic && lane) captureControl(lane.moves, key, engine.heard(t.id), value)
  }
  /** Record straight away on an armed track. Without one, ask what to record. */
  function startRecording() {
    const armed = current.current.tracks.find((t) => t.id === arm)
    if (!armed) return show('record')
    void record(armed.instrument === 'audio', prefs.count, inputSettings().punch)
  }
  function micLost() {
    if (!recordingRef.current?.mic) return
    const { started } = recordingRef.current
    ref.current.stop()
    tell(
      started
        ? 'The microphone was disconnected. Forma kept what it had recorded.'
        : 'The microphone was disconnected during the count-in, so nothing was recorded.',
    )
  }
  async function record(mic: boolean, bars = 0, punch = false) {
    if (inGrid.current) setGrid(false)
    if (recordingRef.current || preparing.current || finishing.current || unplaced || busy) return
    preparing.current = true
    show('')
    if (running.current) stop()
    const p = current.current
    const source = p.tracks.find((t) => t.id === arm) || track
    let t = source
    if (mic ? t.instrument !== 'audio' : t.instrument === 'audio')
      t = { ...makeTrack(mic ? 'audio' : 'piano', p.tracks.length), ...(mic ? { name: 'Voice' } : {}) }
    try {
      await engine.ready(p)
      const stream = mic ? await recordMic(engine.clock!, () => micLost()) : undefined
      if (current.current !== p) {
        stream?.cancel()
        tell('The project changed while preparing. Start the take again.')
        return
      }
      const from = punch ? p.loopStart : clock.value
      const preRoll = bars * meter(p).at(from).beats
      recordingRef.current = {
        take: new MidiTake(recordingLane(t, source.id), from, punch ? p.loopEnd : undefined),
        from,
        to: punch ? p.loopEnd : undefined,
        preRoll,
        started: false,
        late: 0,
        began: 0,
        mic: stream,
      }
      setCountIn(preRoll)
      setRecording(true)
      setArm(t.id)
      await play(from)
      if (stream?.instead) tell('The input you chose isn’t connected. Recording from “' + stream.instead + '”.')
    } catch (e) {
      tell('Recording unavailable. ' + errorText(e))
    } finally {
      preparing.current = false
    }
  }
  function placeAudio(source: Track, c: Clip, mode: 'record' | 'import') {
    // Nothing may yield between choosing a lane from the current song and committing it.
    const p = current.current
    const t = takeDestination(p, source, c, mode)
    const next = { ...t, clips: [...t.clips, c] }
    if (p.tracks.some((x) => x.id === t.id)) {
      if (!modTrack(t, next)) return
    } else {
      if (!patch({ tracks: [...p.tracks, next] })) return
      if (mode === 'record') setArm(t.id)
    }
    choose(next, c)
    scrollTrack(t.id)
    openPanel(c.audio ? 'Audio' : 'Piano Roll')
    return true
  }
  async function finishRecording() {
    const r = recordingRef.current
    if (!r) return
    recordingRef.current = null
    setMidiPreview(null)
    setRecording(false)
    if (!r.started) {
      if (!r.mic) silence()
      r.mic?.cancel()
      tell('Count-in cancelled.')
      return
    }
    const duration = Math.min(clock.value, r.to ?? Infinity) - r.from,
      p = current.current
    for (const { track } of r.take.lanes.values()) engine.resetLive(track.id)
    // Release monitored voices without capturing another note-off after Stop.
    if (!r.mic) silence()
    const source = r.take.lane.track
    const song = history.current
    let captured: Blob | undefined
    const parts = r.mic ? [] : r.take.finish(p, duration)
    finishing.current = true
    if (r.mic) setBusy('Finishing microphone take…')
    try {
      if (!r.mic) {
        if (!parts.length)
          return tell('No notes recorded. Play your MIDI or computer keyboard during recording.')
        const { tracks, focus } = placeMidiParts(p, parts, source.id)
        if (!tracks.some((t, i) => t !== p.tracks[i]))
          return tell('No controller moves inside the recording range.')
        if (!patch({ tracks })) throw Error('The take no longer fits in this song.')
        if (focus) {
          setArm(focus.track.id)
          choose(focus.track, focus.clip)
          scrollTrack(focus.track.id)
          openPanel('Piano Roll')
        } else tell('Recorded MIDI automation on ' + source.name + '.')
        return
      }
      const t = p.tracks.find((x) => x.id === source.id) || source
      // The singer followed what they heard, which is behind the song by the wait for
      // slow effects, and the sound took time to leave the computer and come back in.
      const end = r.began + timing(p).span(r.from, r.from + Math.max(0, duration))
      const done = await r.mic.stop(r.began, end, r.late, home.hosted || !!room, wholeTakes(p))
      captured = done.file
      let c = await importAudio(captured, takeName(t, p.tracks), p, r.from)
      const late = timing(p).advance(r.from, done.skip) - r.from
      if (late > 0 && c.duration > late * 2) c = { ...sliceClip(c, late, c.duration - late, p.bpm), start: r.from }
      if (r.to !== undefined && c.duration > r.to - r.from) c = sliceClip(c, 0, r.to - r.from, p.bpm)
      if (history.current !== song) throw Error('The song changed while finishing this take.')
      if (!placeAudio(source, c, 'record')) throw Error('The take no longer fits in this song.')
      if (done.clipped) tell('That take was too loud and distorted. Turn your microphone or interface down a little.')
    } catch (e) {
      const reason = errorText(e)
      if (captured) setUnplaced({ reason, audio: captured })
      else if (parts.some(recoverable))
        setUnplaced({ reason, midi: () => exportMidiParts(p, parts.filter(recoverable)) })
      else tell(reason)
    } finally {
      finishing.current = false
      if (r.mic) setBusy('')
    }
  }
  function bendTrack(p: Project, id: string) {
    const lane = recordingRef.current?.take.lanes.get(id)
    // Only a temporary piano created for an audio lane can be absent from the project.
    const track = lane && lane.laneId !== id ? lane.track : p.tracks.find((t) => t.id === id)
    return track?.instrument === 'audio' || track?.instrument === 'drums' ? undefined : track
  }
  function centerBend(id: string, retiring = false) {
    bent.current.delete(id)
    const t = bendTrack(current.current, id)
    if (t) engine.control(t, 'bend', 0.5)
    const r = recordingRef.current
    const lane = r?.take.lanes.get(id)
    if (!lane?.bent) return
    lane.bent = false
    // Only a physical release on a valid lane can carry a count-in gesture
    // into the take. Retiring a strip only closes an actual recorded bend.
    if (!r?.started || r.mic) return
    const last = lane.moves.get('bend')?.at(-1)
    if (retiring && (!last || last.value === 0.5)) return
    captureControl(lane.moves, 'bend', engine.heard(id), 0.5, retiring)
  }
  function resetWheel() {
    for (const id of bent.current) centerBend(id)
  }
  controller.onInput = (message, mapping) => {
    const p = current.current
    const r = recordingRef.current
    const lane = r?.take.lane
    const slot = mapping?.slot || 0
    const t =
      slot && !globalControl(mapping!.target)
        ? p.tracks[slot - 1]
        : p.tracks.find((q) => q.id === (lane?.track.id || now.current.track.id)) ||
          lane?.track ||
          p.tracks[0]
    if (!t) return
    if (message.cc === pitchWheel) {
      const value = message.raw / 16384
      if (value === 0.5) return resetWheel()
      if (!bendTrack(p, t.id)) return
      engine.control(t, 'bend', value)
      bent.current.add(t.id)
      if (r && !r.mic && t.id === lane?.track.id) {
        lane.bent = true // include bends played during this take's count-in
        if (r.started) captureControl(lane.moves, 'bend', engine.heard(t.id), value)
      }
      return
    }
    if (!mapping || busy || unplaced || !ready) return
    const { target } = mapping
    const action = resolveControl(mapping, p, t)
    if (action.current == null) return
    const last =
      lane && t.id === lane.track.id && automated(target) ? lane.moves.get(target)?.at(-1)?.value : undefined
    const value = controller.motion(
      mapping,
      globalControl(target) ? 'global' : t.id,
      message.raw,
      last ?? action.current,
    )
    if (value === undefined) return
    const group = 'control:' + mapping.id + ':' + t.id
    if (r && !r.mic && controller.rig.write && automated(target) && lane?.track.id === t.id) {
      if (r.started) {
        engine.control(t, target, value)
        captureControl(lane.moves, target, engine.heard(t.id), value)
      }
      return
    }
    if (target === 'scene') {
      if (inGrid.current) launchScene(slot)
      else tell('Open Live grid to launch a scene.')
      return
    }
    if (target === 'play') {
      togglePlay()
      return
    }
    if (target === 'rewind') {
      stop(true)
      return
    }
    if (target === 'loop') {
      setLoop((x) => !x)
      return
    }
    if (target === 'metro') {
      setMetro((x) => !x)
      return
    }
    if (target === 'prev' || target === 'next') {
      if (!r) {
        const chosen =
          p.tracks[clamp(p.tracks.indexOf(t) + (target === 'prev' ? -1 : 1), 0, p.tracks.length - 1)]
        choose(chosen, chosen.clips[0])
        scrollTrack(chosen.id)
      }
      return
    }
    if (target === 'master') patch({ master: value }, group)
    else modTrack(t, action.edit(value), group)
  }
  async function toggleMidi() {
    if (midiDetach.current) {
      midiDetach.current()
      midiDetach.current = null
      setMidi(null)
      controller.learn()
      resetWheel()
      silence()
      return
    }
    try {
      void engine.ready(current.current).catch((e) => tell(errorText(e)))
      midiDetach.current = await connectMidi(
        (p, v) => ref.current.note(p, v),
        (names) => {
          resetWheel()
          setMidi(names)
        },
        controller,
      )
    } catch (e) {
      return errorText(e)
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
  function toggleLiveNotes() {
    const enabled = !liveNotes
    socket.current?.setLiveNotes(enabled)
    setLiveNotes(enabled)
    // A running transport already has its playback buffers, including live scenes.
    if (enabled && !running.current) void engine.ready(current.current).catch((e) => tell(errorText(e)))
  }
  function session(id: string, initial: Project | null, folder = 0) {
    socket.current?.close()
    setLiveNotes(false)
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
          if (inGrid.current || !following.current || recordingRef.current || now.current.dialog === 'rides')
            return
          if (playing) play(beat, { at: performance.now() - elapsed * 1000, cycle })
          else {
            stop(false, false)
            clock.change(beat)
          }
        },
        onNote: (id, pitch, v, player) => {
          const t = current.current.tracks.find((x) => x.id === id)
          if (!v) engine.noteOff(id, pitch, player)
          else if (t) engine.noteOn(t, pitch, v, player)
        },
      },
      { folder },
    )
  }
  /** A session holds less sound than a device, so a long song goes in with smaller copies. */
  async function share() {
    if (recordingRef.current || finishing.current || busy) return
    const song = current.current
    const { fitsServer, lighten } = await import('./stemImport/lighten')
    if (fitsServer(song)) return session(roomId(), song)
    setBusy('Getting the song ready to share…')
    try {
      const light = await lighten(song, setBusy)
      if (current.current !== song) throw Error('The song changed while it was getting ready. Start the session again.')
      // The recordings as they were stay in Version history.
      await saveVersion(song, 'Before sharing · ' + song.name)
      if (current.current !== song) throw Error('The song changed while it was getting ready. Start the session again.')
      session(roomId(), light)
      tell('Long recordings were shared as smaller copies. The originals are in Version history.')
    } catch (e) {
      tell(errorText(e))
    } finally {
      setBusy('')
    }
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
      restoreDraft()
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
  async function load(p: Project, folder = 0, prepare?: () => Promise<void>) {
    if (recordingRef.current || finishing.current || unplaced) {
      tell('Finish recording before opening a different project.')
      return false
    }
    if (
      !room &&
      latestSave.current === 'Save failed' &&
      !window.confirm('This song has unsaved changes. Open a different project without saving them?')
    )
      return false
    // Only checkpoint the outgoing song after the user agrees to switch.
    // Importing a transfer can involve another asynchronous write.
    if (prepare) {
      const before = current.current
      await prepare()
      if (current.current !== before || recordingRef.current)
        throw Error('The project changed during import. Try again.')
    }
    let lighter = false
    if (home.hosted) {
      const { fitsServer, lighten } = await import('./stemImport/lighten')
      if (!fitsServer(p))
        try {
          p = await lighten(p, setBusy)
          lighter = true
        } catch (e) {
          tell(errorText(e))
          return false
        } finally {
          setBusy('')
        }
    }
    // Recording into the loop belongs to the song it was chosen for.
    setInput({ punch: false })
    if (room) leave(false)
    else if (!prepare && current.current.tracks.some((t) => t.clips.length))
      saveVersion(current.current, 'Autosave').catch(() =>
        tell('A version of the previous song couldn’t be saved. This device may be low on space.'),
      )
    if (!home.hosted) {
      const old = device.current
      if (!room && old)
        old
          .save(current.current)
          .catch(() => tell('The previous song couldn’t be saved. This device may be low on space.'))
          .finally(() => old.close())
      else old?.close()
      device.current = new DeviceSong(folder, true)
      window.history.replaceState(null, '', deviceURL(device.current.id))
    }
    setGrid(false)
    displayPicture(false)
    storeSet([], true)
    stop(true)
    setArm('')
    setZoom(1)
    resetHistory()
    apply(p, false)
    if (home.hosted) {
      guest.current = true
      session(roomId(), p, folder)
    }
    choose(p.tracks[0], p.tracks[0].clips[0])
    show('')
    openPanel('Instrument')
    if (lighter) tell('This server holds less sound than a file, so long recordings were opened as smaller copies. Keep your file for the originals.')
    return true
  }
  /** The project folder that work sent here belongs in. */
  const sentTo = () => {
    const params = new URLSearchParams(location.search)
    return (params.has('transfer') && Number(params.get('folder'))) || 0
  }
  /** Files that belong in another workspace, waiting for a choice. */
  const [away, setAway] = useState<Sorted[]>([])
  /** Stems that were dropped or picked, waiting for a look before they become a song. */
  const [stems, setStems] = useState<{
    files: Sorted[]
    problems: string[]
    fresh: boolean
    done: (added: boolean) => void
  }>()
  const pickingStems = useRef(false)
  function pickFile(what: 'project' | 'stems' | 'any' = 'any') {
    const input = fileInput.current
    if (!input) return
    pickingStems.current = what === 'stems'
    input.accept =
      what === 'project' ? '.forma,.json,.zip' : what === 'stems' ? 'audio/*,.mid,.midi,.zip,.caf,.aif,.aiff' : anyFile
    input.click()
  }
  // Every drop and picker comes through here, whatever the files are.
  async function importFiles(
    files: File[],
    place: { at?: number; track?: Track; fresh?: boolean; stems?: boolean } = {},
  ) {
    if (!files.length) return
    if (busy) return tell('Wait for the current operation before importing another file.')
    if (recordingRef.current || preparing.current || finishing.current || unplaced)
      return tell('Finish recording before importing a file.')
    show('')
    setBusy('Reading ' + files[0].name)
    try {
      const plan = planFiles('studio', await sortFiles(files, setBusy))
      if (plan.project?.kind === 'song') {
        const { drawWaves } = await import('./waves')
        return await load(await drawWaves(readProject(await plan.project.file.text())))
      }
      if (plan.project) {
        allowNavigation()
        const url = await importProject(plan.project, setBusy)
        stop()
        location.assign(url)
        return true
      }
      // In a song that has something in it, loose recordings land where they were dropped.
      const together = untouched(current.current) || plan.use.some((f) => f.from)
      if (place.stems ? plan.use.length : !plan.fonts.length && together && looksLikeStems(plan.use)) {
        const { use, away } = plan
        const wanted = use.filter((f) => f.kind === 'audio' || f.kind === 'midi')
        const problems = [
          ...plan.problems,
          ...(away.length ? [awayText('studio', away)] : []),
          ...use.filter((f) => !wanted.includes(f)).map((f) => '“' + f.file.name + '” wasn’t added. Import it on its own.'),
        ]
        setBusy('')
        return await new Promise<boolean>((done) => {
          setStems({ files: wanted, problems, fresh: !!place.fresh, done })
          show('stems')
        })
      }
      if (place.fresh && plan.use.length && !(await load(blank(), sentTo()))) return false
      const at = place.at ?? clock.value
      for (const s of plan.use) {
        setBusy('Importing ' + s.file.name)
        await importOne(await prepareFile('studio', s), s.kind, at, place.track)
      }
      const notes = [...plan.problems]
      if (plan.fonts.length) {
        setBusy('Adding fonts…')
        const { fontMessage, installFonts } = await import('./suite/fonts')
        const result = await installFonts(plan.fonts.map((s) => s.file))
        notes.unshift(fontMessage(result) + (result.families.length ? ' Fonts work in Photo, Video and Boards.' : ''))
      }
      if (notes.length) tell(notes.join(' '))
      if (plan.away.length) {
        setAway(plan.away)
        show('elsewhere')
      }
      return plan.use.length + plan.fonts.length > 0
    } catch (e) {
      tell(errorText(e))
      return false
    } finally {
      setBusy('')
    }
  }
  /** Put imported stems in front of the person, ready to mix. */
  async function takeStems(next: Project, before: Project, where: 'here' | 'new', notes: boolean) {
    if (current.current !== before || recordingRef.current) return false
    if (running.current) stop()
    const had = new Set(before.tracks.map((t) => t.id))
    if (where === 'new' ? !(await load(next, sentTo())) : !edit(next)) return false
    const first = current.current.tracks.find((t) => !had.has(t.id)) ?? current.current.tracks[0]
    if (where === 'here') clock.change(0)
    setZoom(1)
    setGrid(false)
    choose(first, first.clips[0])
    scrollTrack(first.id)
    openPanel('Mixer')
    const added = next.tracks.filter((t) => !had.has(t.id)).length
    tell(
      'Added ' + added + (added === 1 ? ' track' : ' tracks') + ', all lined up at bar 1.' +
        (notes ? ' The notes are muted, because the stems already play them.' : ''),
    )
    return true
  }
  async function importOne(file: File, kind: Sorted['kind'], at: number, target = now.current.track) {
    const song = history.current
    const p = current.current
    const notation = kind === 'score'
    if (notation || kind === 'midi') {
      const score = notation ? await (await import('./notation/read')).importScore(file) : undefined
      const { tracks, bpm, beats, tempos, beatUnit, meters, markers, chords } =
        score || (await importMidi(file))
      if (current.current !== p) throw Error('The project changed during import. Please try again.')
      if (score) {
        const { validateProject } = await import('./validate')
        validateProject(
          { ...p, ...score, key: score.key || p.key, bpm: bpm || p.bpm, beats: beats || p.beats },
          Infinity,
        )
      }
      // A recorded controller pass is an edit, even before the first clip.
      // Keep the instrument and its lanes when adding MIDI or a score.
      const empty = p.tracks.every(
        (t) =>
          !t.clips.length &&
          !t.automation?.length &&
          !Object.values(t.curves ?? {}).some((row) => row?.length),
      )
      if (empty) {
        const imported = {
          ...(score ? { name: score.name || p.name, key: score.key || p.key } : {}),
          tracks,
          bpm: bpm || p.bpm,
          beats: beats || p.beats,
          beatUnit,
          meters,
          tempos,
          chords: chords || p.chords,
          markers: markers || p.markers,
        }
        if (!patch({ ...imported, loopStart: 0, loopEnd: Math.min(32768, endBeat({ ...p, ...imported })) }))
          return
      } else {
        if (tracks.length + p.tracks.length > 128)
          throw Error('Choose fewer parts or an empty song for this import.')
        if (current.current !== p) throw Error('The project changed during import. Please try again.')
        if (!patch({ tracks: [...p.tracks, ...tracks] })) return
        if (tempos || meters || score)
          tell(
            'Added tracks at this project’s timing. Import into an empty song to keep the original tempo and meter map.',
          )
      }
      const first = tracks.find((t) => t.clips.length) ?? tracks[0]
      choose(first, first.clips[0])
      if (!notation && !first.clips.length) {
        setGrid(false)
        setLane(first.curves?.bend?.length ? 'bend' : 'volume')
        setTool('Automate')
        openPanel('Instrument')
      } else openPanel(notation ? 'Score' : 'Piano Roll')
      scrollTrack(first.id)
    } else {
      const c = await importAudio(file, file.name, p, at)
      if (history.current !== song) throw Error('The song changed during import. Please try again.')
      placeAudio(target, c, 'import')
    }
  }
  const announceSave = useRef(false)
  /** Songs save themselves. This saves right away and says where. */
  function saveNow() {
    if (room)
      return tell(
        !home.hosted
          ? 'Everyone in this session has the latest song. Use Download project to keep a copy.'
          : status === 'Live'
            ? 'Saved to your library'
            : 'Not saved yet. Forma is reconnecting and will save as soon as it can.',
      )
    if (saved === 'Saved') return tell('Saved on this device')
    announceSave.current = true
    history.current.last = undefined
    setSaved('Saving')
    setRetry((n) => n + 1)
  }
  useEffect(() => {
    if (!announceSave.current || (saved !== 'Saved' && saved !== 'Save failed')) return
    announceSave.current = false
    if (saved === 'Saved') tell('Saved on this device')
  }, [saved])
  async function saveFile(type: 'mp3' | 'wav' | 'midi' | 'forma' | 'stems', options?: MasterOptions & StemOptions) {
    show('')
    const abort = new AbortController()
    const signal = abort.signal
    const mixing = type === 'wav' || type === 'mp3'
    if (type === 'stems' || mixing) exporting.current = abort
    setBusy(mixing ? 'Bouncing stereo mix…' : 'Preparing download…')
    try {
      const blob =
        type === 'stems'
          ? await (await import('./stems')).stems(project, setBusy, { ...options, signal })
          : mixing
            ? await engine.render(options?.fixed ? loopProject(project) : project, {
                ...options,
                mp3: type === 'mp3',
                signal,
                onProgress: (done) => setBusy('Bouncing stereo mix… ' + Math.floor(done * 100) + '%'),
                onReport: (report) => {
                  const { outputLufs, outputPeakDb, limited } = report
                  if (!Number.isFinite(outputLufs)) tell('The mix is silent or too quiet to measure.')
                  else
                    tell(
                      type.toUpperCase() +
                        ' · ' +
                        outputLufs.toFixed(1) +
                        ' LUFS · ' +
                        outputPeakDb.toFixed(1) +
                        ' dBTP' +
                        (limited
                          ? options?.target
                            ? ' · Gain capped to protect peaks'
                            : ' · Turned down ' + Math.abs(report.gainDb).toFixed(1) + ' dB so it doesn’t distort'
                          : outputPeakDb > 0
                            ? ' · Peaks exceed 0 dB'
                            : ''),
                    )
                },
              })
            : type === 'midi'
              ? exportMidi(project)
              : writeProject(project)
      signal.throwIfAborted()
      download(
        blob,
        safeFilename(project.name) +
          (type === 'stems' ? ' stems.zip' : '.' + (type === 'midi' ? 'mid' : type)),
      )
    } catch (e) {
      tell(signal.aborted ? 'Export cancelled' : errorText(e))
    } finally {
      exporting.current = null
      setBusy('')
    }
  }
  useEffect(() => {
    if (!ready || room || loadError || !prefs.checkpoint) return
    let previous = current.current
    const timer = window.setInterval(() => {
      const song = current.current
      if (song === previous || recordingRef.current) return
      previous = song
      void checkpoint(song, device.current?.id ?? localKey()).catch(() => {
        tell('An automatic version couldn’t be saved. This device may be low on space.')
      })
    }, prefs.checkpoint * 60000)
    return () => clearInterval(timer)
  }, [ready, room, loadError, prefs.checkpoint])
  const commandKeys = useMemo(() => keyIndex(prefs), [prefs])
  const previousSnap = useRef(1)
  const taps = useRef<number[]>([])
  function updatePrefs(next: Preferences) {
    if (next.snap !== prefs.snap) setSnap(next.snap)
    if (next.cycle !== prefs.cycle) setLoop(next.cycle)
    if (next.metro !== prefs.metro) setMetro(next.metro)
    if (next.zoom !== prefs.zoom) setZoom(next.zoom)
    if (next.octave !== prefs.octave) setOct(next.octave)
    if (next.typing !== prefs.typing) {
      keyNotes.current.clear()
      silence()
    }
    setPrefs(next)
    try {
      localStorage.setItem(prefsKey, JSON.stringify(next))
    } catch {
      tell('Settings only available until you reload.')
    }
  }
  function pickLayout(layout: Layout) {
    updatePrefs(withLayout(prefs, layout))
    tell(
      layout === 'Forma'
        ? 'Forma shortcuts on'
        : layout + ' shortcuts on. ' + displayKey(assigned({ ...prefs, layout }, 'typing')) + ' plays notes.',
    )
  }
  function playAt(at: number) {
    if (recordingRef.current) return
    seek(at)
    if (!running.current) void play(at)
  }
  function keyAction(id: string) {
    const jump = (x: number) => seek(Math.min(32768, Math.max(0, x)))
    const go = (delta: number) => {
      const list = shownTracks(project)
      const here = list.indexOf(track)
      // From inside a closed folder, go on to the nearest track in view.
      const at = project.tracks.indexOf(track)
      const beyond = list.filter((t) => Math.sign(project.tracks.indexOf(t) - at) === Math.sign(delta))
      const target = here < 0 ? beyond.at(delta > 0 ? 0 : -1) : list[here + delta]
      if (target) {
        choose(target, target.clips[0])
        scrollTrack(target.id)
      }
    }
    const all = () => regions(project)
    const bar = meter(project)
    const at = clock.value
    const toggle = (p: Panel) => {
      if (panel === p && !folded) setFolded(true)
      else openPanel(p)
    }
    const markers = [...(project.markers || [])].sort((a, b) => a.beat - b.beat)
    const filter = (fn: (r: Region) => boolean) => markRegions(all().filter(fn))
    const selectRelative = (by: number) => {
      const rows = [...track.clips].sort((a, b) => a.start - b.start)
      const idx = clip ? rows.indexOf(clip) : by > 0 ? -1 : rows.length
      const target = rows[idx + by]
      if (target) choose(track, target)
    }
    if (/^mute\d$/.test(id)) {
      const t = project.tracks[Number(id.slice(4))]
      if (t) modTrack(t, { mute: !t.mute })
      return
    }
    if (/^mark\d$/.test(id)) {
      const m = markers[Number(id.slice(4)) - 1]
      if (m) jump(m.beat)
      else tell('No marker at that number.')
      return
    }
    switch (id) {
      case 'play':
        togglePlay()
        break
      case 'rewind':
        jump(0)
        break
      case 'end':
        jump(all().reduce((n, r) => Math.max(n, lastBeat(r.clip)), 0))
        break
      case 'playFrom':
        playAt(selected.length ? bounds(selected).start : at)
        break
      case 'record':
        if (recording) stop()
        else startRecording()
        break
      case 'stop':
      case 'panic':
        stop()
        silence()
        keyNotes.current.clear()
        break
      case 'prevBar':
        jump(bar.start(Math.max(0, bar.bar(at) - 1)))
        break
      case 'nextBar':
        jump(bar.start(bar.bar(at) + 1))
        break
      case 'metro':
        setMetro((x) => !x)
        break
      case 'count':
        updatePrefs({ ...prefs, count: prefs.count ? 0 : 1 })
        tell(prefs.count ? 'Count-in off' : 'One-bar count-in')
        break
      case 'loop':
        setLoop((x) => !x)
        break
      case 'cycle':
        cycleSelection()
        break
      case 'cycleBars': {
        const { start, end } = selected.length
          ? bounds(selected)
          : { start: project.loopStart, end: project.loopEnd }
        const loopStart = bar.floor(start),
          loopEnd = Math.min(32768, bar.start(Math.ceil(bar.barsAt(end) - 1e-8)))
        if (loopEnd > loopStart) {
          patch({ loopStart, loopEnd })
          setLoop(true)
        }
        break
      }
      case 'cyclePrev':
      case 'cycleNext': {
        const len = project.loopEnd - project.loopStart
        const loopStart = clamp(project.loopStart + (id === 'cyclePrev' ? -len : len), 0, 32768 - len)
        patch({ loopStart, loopEnd: loopStart + len })
        break
      }
      case 'markerCycle': {
        const m = markers.findLast((x) => x.beat <= at)
        const loopEnd = markers.find((x) => x.beat > at)?.beat ?? Math.min(32768, endBeat(project))
        const loopStart = m?.beat || 0
        if (loopEnd > loopStart) {
          patch({ loopStart, loopEnd })
          setLoop(true)
        }
        break
      }
      case 'startLoop':
        jump(project.loopStart)
        break
      case 'endLoop':
        jump(project.loopEnd)
        break
      case 'marker':
        marker()
        break
      case 'prevMarker':
      case 'nextMarker': {
        const m =
          id === 'nextMarker'
            ? markers.find((x) => x.beat > at + 0.0001)
            : markers.findLast((x) => x.beat < at - 0.0001)
        if (!m) {
          tell('No more markers in that direction.')
          break
        }
        const end =
          markers[markers.indexOf(m) + 1]?.beat ?? Math.max(endBeat(project), bar.start(bar.bar(m.beat) + 1))
        if (end <= 32768 && end > m.beat + 0.01) {
          patch({ loopStart: m.beat, loopEnd: end })
          setLoop(true)
        }
        jump(m.beat)
        break
      }
      case 'goTo':
        show('position')
        break
      case 'tap': {
        const now = performance.now(),
          a = taps.current
        if (now - (a.at(-1) ?? 0) > 2500) a.length = 0
        a.push(now)
        if (a.length > 8) a.shift()
        if (a.length > 1) {
          const bpm = Math.max(20, Math.min(400, Math.round(((a.length - 1) * 60000) / (now - a[0]))))
          patch({ bpm }, 'tap-tempo')
          tell(bpm + ' BPM')
        } else tell('Keep tapping to set tempo')
        break
      }
      case 'snap':
        if (snap === 0.01) setSnap(previousSnap.current)
        else {
          previousSnap.current = snap
          setSnap(0.01)
        }
        break
      case 'settings':
      case 'keys':
        show('preferences')
        break
      case 'find':
        show('find')
        break
      case 'notes':
        if (!recording) {
          stop(false, false)
          show('review')
        }
        break
      case 'guide':
        show('help')
        break
      case 'save':
        saveNow()
        break
      case 'download':
        void saveFile('forma')
        break
      case 'open':
        pickFile('project')
        break
      case 'import':
        pickFile()
        break
      case 'version':
        void saveVersion(project, 'Snapshot · ' + project.name)
          .then(() => tell('Saved in Version history'))
          .catch(() => tell('That version couldn’t be saved. This device may be low on space.'))
        break
      case 'history':
        show('versions')
        break
      case 'project':
        show('timing')
        break
      case 'midiOut':
        void saveFile('midi')
        break
      case 'undo':
      case 'undoStep':
        undo()
        break
      case 'redo':
        undo(true)
        break
      case 'sounds':
        if (sounds) setSounds(null)
        else openSounds()
        break
      case 'library':
        if (sounds?.tab === 'Instruments') setSounds(null)
        else openSounds('Instruments')
        break
      case 'mixer':
        toggle('Mixer')
        break
      case 'piano':
        toggle('Piano Roll')
        break
      case 'score':
        toggle('Score')
        break
      case 'audio':
        toggle('Audio')
        break
      case 'pads':
        if (track.instrument === 'drums') toggle('Pads')
        else tell('Select a drum track to open Pads.')
        break
      case 'instrument':
        toggle(
          track.sampler
            ? 'Sampler'
            : track.instrument === 'audio'
              ? 'Audio'
              : track.instrument === 'drums'
                ? 'Pads'
                : 'Instrument',
        )
        break
      case 'effects':
        toggle('Effects')
        break
      case 'rename':
        setRenaming(track.id)
        scrollTrack(track.id)
        break
      case 'inspector':
        show('track')
        break
      case 'automation':
        setTool(tool === 'Automate' ? 'Select' : 'Automate')
        break
      case 'rides':
        openRides()
        break
      case 'grid':
        setGrid(!grid)
        break
      case 'dock':
        setFolded(!folded)
        break
      case 'arrange':
        setGrid(false)
        setFolded(true)
        setSounds(null)
        break
      case 'zoomIn':
        setZoom((z) => z * 1.5)
        break
      case 'zoomOut':
        setZoom((z) => z / 1.5)
        break
      case 'zoomFit':
        if (selected.length && zoom === 1) {
          const { start, end } = bounds(selected)
          const total = bar.start(Math.max(16, Math.ceil(bar.barsAt(endBeat(project)))))
          setZoom((total / Math.max(1e-6, end - start)) * 0.88)
          requestAnimationFrame(() => {
            const el = document.querySelector('.arrange-scroll'),
              lane = el?.querySelector('.ruler')
            if (!el || !lane) return
            const side = el.scrollWidth - lane.clientWidth
            el.scrollLeft =
              ((start + end) / 2 / total) * lane.clientWidth - (el.clientWidth - side) / 2
          })
        } else setZoom(1)
        break
      case 'fitAll':
        setZoom(1)
        break
      case 'assistant':
        setAi(!ai)
        break
      case 'typing':
        updatePrefs({ ...prefs, typing: !prefs.typing })
        tell(prefs.typing ? 'Command keys on' : 'Typing piano on')
        break
      case 'octDown':
        setOct((x) => Math.max(1, x - 1))
        break
      case 'octUp':
        setOct((x) => Math.min(6, x + 1))
        break
      case 'newAudio':
        addTrack('audio')
        break
      case 'newSynth':
        addTrack('lead')
        break
      case 'previous':
        go(-1)
        break
      case 'next':
        go(1)
        break
      case 'folder':
        folderTracks()
        break
      case 'groupTracks':
        folderTracks(true)
        break
      case 'toggleFolder': {
        const f = project.folders?.find((f) => f.id === track.folder)
        if (f) toggleFolder(f)
        else tell('This track is not in a folder.')
        break
      }
      case 'stepRecord':
        if (!stepping && (!clip || clip.audio)) {
          tell('Choose a MIDI clip to step record into.')
          break
        }
        setStepping(!stepping)
        if (!stepping) openPanel('Piano Roll')
        break
      case 'sharedPlate':
      case 'sharedDelay': {
        try {
          const tracks = selected.length
            ? selected.map((r) => project.tracks.indexOf(r.track) + 1)
            : [project.tracks.indexOf(track) + 1]
          const next = routeSelection(project, tracks, {
            effect: id === 'sharedPlate' ? 'plate' : 'delay',
          })
          if (edit(next)) {
            openPanel('Mixer')
            tell(next.buses.at(-1)!.name + ' · ' + new Set(tracks).size + ' tracks')
          }
        } catch (e) {
          tell((e as Error).message)
        }
        break
      }
      case 'groupMembers':
        if (track.output) filter((r) => r.track.output === track.output)
        else tell('Choose a track with a group output.')
        break
      case 'upTrack':
        moveTrack(track, -1)
        break
      case 'downTrack':
        moveTrack(track, 1)
        break
      case 'mute':
        modTrack(track, { mute: !track.mute })
        break
      case 'solo':
        modTrack(track, { solo: !track.solo })
        break
      case 'arm':
        setArm(arm === track.id ? '' : track.id)
        break
      case 'clearMute':
      case 'clearSolo':
        patch({
          tracks: project.tracks.map((t) => ({ ...t, [id === 'clearMute' ? 'mute' : 'solo']: false })),
        })
        break
      case 'clone':
        duplicateTrack(track)
        break
      case 'copyTrack':
        duplicateTrack({ ...track, clips: [], mute: false, solo: false })
        break
      case 'delTrack':
        removeTracks([track.id])
        break
      case 'bounce':
        void bounce(track)
        break
      case 'lane':
        selectRegions('track')
        break
      case 'inside':
        selectRegions('loop')
        break
      case 'all':
      case 'none':
        selectRegions(id)
        break
      case 'invert':
        filter((r) => !selectedKeys.has(regionKey(r)))
        break
      case 'muted':
        filter((r) => !!r.clip.muted)
        break
      case 'following':
        filter((r) => r.clip.start >= (clip?.start ?? at))
        break
      case 'sameColor':
        filter((r) => r.track.color === track.color)
        break
      case 'overlap': {
        const hits = new Set<Clip>()
        for (const t of project.tracks) {
          let longest: Clip | undefined
          for (const c of [...t.clips].sort((a, b) => a.start - b.start)) {
            if (longest && lastBeat(longest) > c.start + 1e-6) {
              hits.add(longest)
              hits.add(c)
            }
            if (!longest || lastBeat(c) > lastBeat(longest)) longest = c
          }
        }
        filter((r) => hits.has(r.clip))
        break
      }
      case 'laneFollowing':
        filter((r) => r.track === track && r.clip.start >= (clip?.start ?? at))
        break
      case 'firstClip':
      case 'lastClip':
      case 'extendLeft':
      case 'extendRight': {
        const sorted = [...track.clips].sort((a, b) => a.start - b.start)
        const index = clip ? sorted.indexOf(clip) : -1
        const target =
          id === 'firstClip'
            ? sorted[0]
            : id === 'lastClip'
              ? sorted.at(-1)
              : sorted[index + (id === 'extendLeft' ? -1 : 1)]
        if (target) {
          if (id.startsWith('extend')) toggleRegion(track, target)
          else choose(track, target)
        }
        break
      }
      case 'regionLeft':
        selectRelative(-1)
        break
      case 'regionRight':
        selectRelative(1)
        break
      case 'copy':
      case 'cut':
        copySelection(id === 'cut')
        break
      case 'paste':
        paste()
        break
      case 'pasteOverlap':
        paste('overlap')
        break
      case 'del':
      case 'delBack':
        remove()
        break
      case 'loopClip':
        loopRegions()
        break
      case 'duplicate':
        duplicate()
        break
      case 'split':
        split()
        break
      case 'splitCycle':
        section('split')
        break
      case 'join':
        joinRegions()
        break
      case 'regionMute':
        muteRegions()
        break
      case 'regionUnmute':
        edit(updateRegions(project, selected, (c) => ({ ...c, muted: false })))
        break
      case 'reverse':
        edit(
          updateRegions(
            project,
            selected.filter((x) => x.clip.audio),
            (c) => ({ ...c, reverse: !c.reverse }),
          ),
        )
        break
      case 'clip':
        if (clip) show('clip')
        else tell('Select a region first.')
        break
      case 'quantize':
      case 'half':
        quantizeRegions(id === 'half' ? 0.5 : 1)
        break
      case 'left':
      case 'right':
        nudge(id === 'left' ? -1 : 1)
        break
      case 'shorter':
      case 'longer':
        void stretch(id === 'longer' ? 1 : -1)
        break
      case 'pitchUp':
      case 'pitchDown':
      case 'octaveUp':
      case 'octaveDown':
        transpose((id.startsWith('octave') ? 12 : 1) * (id.endsWith('Up') ? 1 : -1))
        break
      case 'insert':
      case 'remove':
      case 'lift':
        section(id)
        break
      case 'repeat':
        section('duplicate')
        break
      case 'select':
        setTool('Select')
        break
      case 'erase':
        setTool('Erase')
        break
      case 'draw':
        setTool('Draw')
        break
      case 'paint':
        setTool('Paint')
        break
      case 'playTool':
        setTool('Play')
        break
      case 'muteTool':
        setTool('Mute')
        break
      case 'scissors':
        setTool('Split')
        break
      case 'toolMenu':
        show('tools')
        break
      case 'new':
      case 'add':
      case 'midi':
      case 'players':
      case 'export':
        show(id)
        break
    }
  }
  function hotkey(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing) return
    // Saving works during an import or in a dialog too. Otherwise the browser offers to save the web page.
    if (ready && commandKeys.get(chord(e)) === 'save') {
      e.preventDefault()
      if (!e.repeat) saveNow()
      return
    }
    if (document.querySelector('dialog[open]')) return
    if (e.key === 'Escape') {
      if (!dialog && !busy && !grid) {
        if (multi) selectMode(false)
        if (selected.length > 1) choose(track, clip)
        setTool('Select')
      }
      show('')
      if (e.target instanceof HTMLTextAreaElement) e.target.blur()
      return
    }
    const el = e.target
    if (
      dialog ||
      busy ||
      !ready ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement ||
      (el instanceof HTMLElement && el.isContentEditable)
    )
      return
    if (
      el instanceof HTMLInputElement &&
      (el.type !== 'range' || /^(Arrow|Home|End|Page|Backspace|Delete)/.test(e.key))
    )
      return
    if (
      el instanceof HTMLElement &&
      el.closest('button,[role=button],[role=slider]') &&
      // Alt with an arrow moves, transposes or resizes the clip that has the keyboard.
      !(e.altKey && el.closest('[data-region]')) &&
      ['Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
    )
      return
    const key = chord(e)
    if (grid && e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
      e.preventDefault()
      if (!e.repeat) launchScene(+e.code.slice(5) - 1)
      return
    }
    const kit = playsKit(recordingRef.current?.take.lane.track || now.current.track)
    const step = keys.indexOf(key.toLowerCase())
    const typed =
      !prefs.typing || key.length !== 1
        ? undefined
        : kit
          ? drumPitch(prefs.drumKeys, key)
          : step < 0
            ? undefined
            : (octave + 1) * 12 + step
    if (typed !== undefined) {
      e.preventDefault()
      if (e.repeat || keyNotes.current.has(e.code)) return
      const pitch = typed
      keyNotes.current.set(e.code, pitch)
      note(pitch, prefs.velocity)
      return
    }
    // A pad key still reaches its own command with Shift held.
    const plain = /^Shift\+(.)$/.exec(key)?.[1]
    const covered = prefs.typing && kit && plain && drumPitch(prefs.drumKeys, plain) !== undefined
    const id = commandKeys.get(key) ?? (covered ? commandKeys.get(plain) : undefined)
    if (!id) return
    if ((id === 'copy' || id === 'cut') && (!selected.length || window.getSelection()?.toString())) return
    if ((id === 'paste' || id === 'pasteOverlap') && !clipboard.current.length) return
    if (
      grid &&
      [
        'all',
        'lane',
        'join',
        'cycle',
        'regionMute',
        'quantize',
        'half',
        'left',
        'right',
        'shorter',
        'longer',
        'pitchUp',
        'pitchDown',
        'octaveUp',
        'octaveDown',
      ].includes(id)
    )
      return
    if (recordingRef.current && !['record', 'play', 'stop', 'panic', 'metro', 'mute', 'solo'].includes(id))
      return
    e.preventDefault()
    if (
      e.repeat &&
      ![
        'left',
        'right',
        'shorter',
        'longer',
        'pitchUp',
        'pitchDown',
        'previous',
        'next',
        'prevBar',
        'nextBar',
        'zoomIn',
        'zoomOut',
        'regionLeft',
        'regionRight',
      ].includes(id)
    )
      return
    keyAction(id)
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
    const reloadRoom = () => location.reload()
    window.addEventListener('hashchange', reloadRoom)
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
    } else if (fresh) {
      clock.change(0)
      if (home.hosted) {
        guest.current = true
        session(roomId(), fresh.project, fresh.folder)
      } else {
        device.current = new DeviceSong(fresh.folder, true)
        window.history.replaceState(null, '', deviceURL(device.current.id))
      }
      setReady(true)
    } else
      restoreDraft(new URLSearchParams(location.hash.slice(1)).get('song'))
        .then((p) => {
          if (p) {
            clock.change(0)
            current.current = p
            setProject(p)
            choose(p.tracks[0], p.tracks[0].clips[0])
          }
        })
        .catch((e) => {
          if (!home.hosted && new URLSearchParams(location.hash.slice(1)).has('song')) failBoot(errorText(e))
          else tell('This browser is blocking storage, so songs can’t save here. Use File → Download project to keep your work.')
        })
        .finally(() => {
          setReady(true)
          const params = new URLSearchParams(location.search)
          if (params.has('demo')) show('demo')
          else if (params.has('transfer')) show('transfer')
        })
    return () => {
      compact.removeEventListener('change', adapt)
      socket.current?.close()
      midiDetach.current?.()
      window.removeEventListener('hashchange', reloadRoom)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [])
  // On a server, the song has to exist there before anything joins it.
  const waiting = useRef(sent)
  useEffect(() => {
    if (!ready || !waiting.current || (home.hosted && status !== 'Live')) return
    const files = waiting.current
    waiting.current = undefined
    void importFiles(files, { stems: true })
  }, [ready, status])
  useEffect(() => {
    if (!ready || loadError) return
    if (room) {
      setSaved('Session')
      return
    }
    let valid = true
    let writing = false
    const slot = device.current
    function save() {
      if (writing || !valid || current.current !== project) return
      writing = true
      void (home.hosted ? saveDraft(localKey(), project) : (slot?.save(project) ?? Promise.reject()))
        .then(() => {
          if (!valid || current.current !== project) return
          if (!home.hosted && slot && slot === device.current) {
            const params = new URLSearchParams(location.search)
            // Preserve a pending cross-app transfer until it is accepted.
            if (!params.has('transfer')) window.history.replaceState(null, '', deviceURL(slot.id))
            if (slot.forked) {
              slot.forked = false
              tell('Another tab changed this song. Your edits are in a new local copy.')
            }
          }
          detach()
          setSaved('Saved')
        })
        .catch(() => {
          writing = false
          if (valid && current.current === project) setSaved('Save failed')
        })
    }
    function hidden() {
      if (document.hidden) save()
    }
    function guard(e: BeforeUnloadEvent) {
      save()
      e.preventDefault()
      e.returnValue = true
    }
    function detach() {
      valid = false
      window.clearTimeout(id)
      window.removeEventListener('beforeunload', guard)
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', hidden)
    }
    // Waiting for pagehide is too late to start an IndexedDB read + write.
    // Save discrete edits right away. Coalesce continuous gestures such as a
    // fader drag, but flush on hide and guard reload until the write succeeds.
    window.addEventListener('beforeunload', guard)
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', hidden)
    const id = history.current.last ? window.setTimeout(save, 230) : undefined
    if (id === undefined) save()
    return detach
  }, [ready, project, room, loadError, retry])
  function allowNavigation() {
    if (recordingRef.current || preparing.current || finishing.current || unplaced)
      throw Error('Finish recording before switching workspaces.')
    if (room && status !== 'Live') throw Error('Wait for this session to reconnect and save first.')
    if (!room && saved === 'Save failed')
      throw Error('This song hasn’t saved. Try saving again, or use Download project before you leave.')
    if (!room && saved !== 'Saved') throw Error('Wait a moment for this project to save.')
  }
  function navigate(url: string) {
    try {
      allowNavigation()
      stop()
      location.assign(url)
    } catch (e) {
      tell(errorText(e))
    }
  }
  useEffect(() => {
    document.title = project.name + ' · Forma Music'
  }, [project.name])
  return {
    navigate,
    noteClipboard,
    prefs,
    updatePrefs,
    pickLayout,
    renaming,
    setRenaming,
    keyAction,
    playAt,
    paintRegion,
    keyFor: (id: string) => displayKey(assigned(prefs, id)),
    commandFor: (e: KeyboardEvent) => commandKeys.get(chord(e)),
    allowNavigation,
    project,
    current,
    track,
    clip,
    sel,
    selected,
    selectedKeys,
    selectRegions,
    markRegions,
    toggleRegion,
    applyRegions,
    copySelection,
    paste,
    muteRegions,
    nudge,
    joinRegions,
    cycleSelection,
    quantizeRegions,
    section,
    multi,
    selectMode,
    lane,
    setLane,
    choose,
    focusTrack,
    setSel,
    edit,
    patch,
    modTrack,
    modClip,
    separateLoops,
    undo,
    history: history.current,
    addTrack,
    orbit,
    monk,
    plugin,
    pluginFor,
    hostPlugin,
    showPlugin,
    express,
    openRides,
    removeTrack: (t: Track) => removeTracks([t.id]),
    removeTracks,
    rework,
    marked,
    markTrack,
    pickedTracks,
    clearMarks: () => setMarks([]),
    folderTracks,
    toggleFolder,
    stepping,
    setStepping,
    stepNote,
    zoomLimit,
    moveTrack,
    duplicateTrack,
    addClip,
    duplicate,
    remove,
    split,
    transpose,
    scrollTrack,
    busy,
    cancelExport: exporting.current
      ? () => {
          exporting.current?.abort()
          setBusy('Cancelling export…')
        }
      : undefined,
    ready,
    loadError,
    toast,
    tell,
    saved,
    retrySave: () => {
      setSaved('Saving')
      setRetry((n) => n + 1)
    },
    importFiles,
    stems,
    pickingStems,
    takeStems,
    pickFile,
    away,
    saveNow,
    fileInput,
    sentTo,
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
    controller,
    resetWheel,
    toggleMidi,
    record,
    recording,
    midiPreview,
    unplaced,
    clearTake: () => setUnplaced(null),
    countIn,
    arm,
    setArm,
    startRecording,
    soundClock: () => engine.wakeUp(),
    note,
    held,
    octave,
    setOct,
    panel,
    mixTarget,
    targetMix,
    mixBus,
    insertEditor,
    focusInsert,
    masterTarget,
    channelKey,
    channelName,
    modBus,
    updateEQ,
    openPanel,
    height,
    setHeight,
    folded,
    setFolded,
    ai,
    monitor,
    showPicture,
    relink,
    refreshPicture: () => setRelink((x) => x + 1),
    setAi,
    previewOctave,
    sounds,
    setSounds,
    openSounds,
    adopt,
    sampleClip,
    bounce,
    freeze,
    freezing,
    grid,
    setGrid,
    setList,
    quantum,
    setQuantum,
    played,
    keepSet,
    launchScene,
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
    deviceId: device.current?.id,
    guest: guest.current,
    follow,
    toggleFollow,
    liveNotes,
    toggleLiveNotes,
    join: (id: string) => {
      setGrid(false)
      stop(true)
      guest.current = true
      session(id, null)
    },
    share,
    leave,
    status,
    peers,
    name,
    setName,
  }
}
export type Studio = ReturnType<typeof useStudio>
