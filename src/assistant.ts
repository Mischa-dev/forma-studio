import { demo } from './demo/flag'
import { freshNotes, mapPitches, passLength } from './regionLoops'
import { bundledKit } from './percussion'
import { plainly, respell, wanted } from './suite/assist/words'
import { forceModel, normalize, splitCommands } from './assistantSyntax'
import { clipDestination, octaveRequest, selectNotes } from './phraseRequest'
import { harmonyCommand } from './harmony'
import { recognize, shiftChord, tones, type Chord } from './chords'
import { refreshPlayers } from './players/refresh'
import { conduct, mixCommand } from './musicCommands'
import { musicRequest, pointedAt } from './musicRequests'
import { meter, timing } from './conductor'
import { quantizedStart } from './regions'
import { clamp, noteName, uid } from './model'
import type { Clip, Instrument, Project, Selection, Track } from './model'
import { makePattern, makeTrack } from './music'
import { inferIntent } from './intent'
import { defaultTuning, type Tuning } from './tuning'
import { fxTypes, fxCatalog, fxPresets, makeFx, makeFxPreset, type Fx, type FxType } from './fx'
import { catalog } from './instruments'
import { naturalSound, richest } from './studioPatches'
import { loops, presets, loopTrack, presetTrack } from './packs'

export interface AssistantReply {
  message: string
  project?: Project
  selection?: Selection
  source?: string
  /** Nothing here understood the request, so a tool may suit it better. */
  unmatched?: boolean
}

const guide =
  'Select a clip or name a track. Try “transpose up 3 semitones”, “add a hyperpop beat”, “tune my vocals”, “show me synth presets”, or “add a compressor”. Combine edits with “then”.'
const instruments: [Instrument, RegExp][] = [
  ['drums', /\b(drums?|beats?|kick|snare|percussion|hats?|top loop)\b/],
  ['bass', /\b(bass(line)?s?|808s?|sub)\b/],
  ['guitar', /\b(guitars?|acoustic|strum(ming)?)\b/],
  ['piano', /\b(piano|keys|rhodes)\b/],
  ['pad', /\b(pads?|strings?|atmosphere)\b/],
  ['pluck', /\b(plucks?|arp(s|eggio)?)\b/],
  ['lead', /\b(leads?|synths?|melod(y|ies)|hook|riff)\b/],
  ['audio', /\b(audio|vocals?|voice|vox|singing)\b/],
]
const role = (s: string) => instruments.find(([, re]) => re.test(s))?.[0]
const trackRole = (track: Track) =>
  track.instrument === 'audio' ? role(normalize(track.name)) || 'audio' : track.instrument
const selectionOf = (t: Track, c?: Clip) => (c ? { trackId: t.id, clipId: c.id } : { trackId: t.id })
const selectClip = (t: Track, s: Selection) => t.clips.find((c) => c.id === s.clipId)
// A copy keeps the notes that were heard. A session player would write new ones for its new place.
const cloneClip = (c: Clip): Clip => ({ ...c, id: uid(), ...freshNotes(c), player: undefined })
const round = (n: number) => Number(n.toFixed(2))
const pitchNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const pitchClass = (n: number) => ((n % 12) + 12) % 12
const scale = (minor: boolean) => (minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11])
function keyOf(key: string, defaultMinor = false) {
  const match = key.toLowerCase().match(/^([a-g])([#b]?)\s*(maj(or)?|min(or)?|m)?/)
  const root = match
    ? pitchClass(
        pitchNames.indexOf(match[1].toUpperCase()) + (match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0),
      )
    : 0
  const minor = match?.[3] ? !match[3].startsWith('maj') : defaultMinor
  return { root, minor, degrees: scale(minor), name: pitchNames[root] + (minor ? ' minor' : ' major') }
}
function shiftDegree(pitch: number, key: ReturnType<typeof keyOf>, steps: number, minor = key.minor) {
  const pc = pitchClass(pitch - key.root)
  const idx = key.degrees.filter((n) => n <= pc).length - 1
  const degree = idx + steps
  return pitch - key.degrees[idx] + scale(minor)[((degree % 7) + 7) % 7] + 12 * Math.floor(degree / 7)
}

/** The same chord in the other mode, so C, F and G become Cm, Fm and Gm. */
function changeMode(c: Chord, from: ReturnType<typeof keyOf>, to: ReturnType<typeof keyOf>): Chord {
  const move = (n: number) => shiftDegree(48 + n, from, 0, to.minor)
  const symbol = recognize(
    tones(c).map((n) => ({ pitch: move(n) + (n === c.root ? 0 : 12), weight: 1 })),
    to.name,
  )
  return symbol ? { ...c, ...symbol, bass: c.bass === undefined ? undefined : pitchClass(move(c.bass)) } : c
}

function describe(p: Project, t: Track, c?: Clip) {
  const intro =
    (c
      ? c.name +
        ' on ' +
        t.name +
        ' starts at bar ' +
        round(meter(p).barsAt(c.start) + 1) +
        ' and lasts ' +
        round(meter(p).barsAt(c.start + c.duration) - meter(p).barsAt(c.start)) +
        ' bars'
      : t.name + ' has ' + t.clips.length + (t.clips.length === 1 ? ' clip' : ' clips')) + '. '
  let min = 128,
    max = -1,
    count = 0
  for (const clip of c ? [c] : t.clips)
    for (const n of clip.notes) {
      min = Math.min(min, n.pitch)
      max = Math.max(max, n.pitch)
      count++
    }
  const details = count
    ? count + ' notes from ' + noteName(min) + ' to ' + noteName(max) + '. '
    : c?.audio || t.instrument === 'audio'
      ? 'This is recorded audio. Try “reverse it” or “add delay”. '
      : 'Try “add a melody”. '
  return (
    intro +
    details +
    'Project key ' +
    p.key +
    ', ' +
    p.bpm +
    ' BPM in ' +
    p.beats +
    '/' +
    (p.beatUnit || 4) +
    '.'
  )
}

function explain(s: string, p: Project, t: Track, c?: Clip) {
  if (/\b(fuller|wider|mix|mixing|mastering|master)\b/.test(s))
    return 'Balance drums and bass first, bring the lead up until it is clear and pan supporting parts away from the center. Try “harmonize this melody” for a fuller lead or “master this song” for gentle mix compression and a limiter.'
  if (/\b(auto[ -]?tun|tun(e|ing)|retun|pitch correct|correct.*pitch|singing|out of tune)/.test(s))
    return 'Pitch correction works best on a single voice without backing music. Set the song key and select your recording. Try “tune this naturally” for subtle correction or “hard tune this to F# minor” for a snapped sound.'
  if (/\b(compress|limiter|dynamics)/.test(s))
    return 'A compressor softens peaks over a threshold to even out the level. Try “add a compressor at 50% mix” on a vocal. A limiter catches the loudest peaks. Try “add a limiter to the master”.'
  if (/\b(eq|equali[sz]|muddy|frequenc|treble)/.test(s))
    return 'EQ changes the balance of frequencies. For a boomy sound try “cut the lows by 3 dB”. For clarity try “boost the highs by 2 dB”. Small changes go a long way.'
  if (/\b(record|mic|microphone)\b/.test(s))
    return 'Choose an audio track to record a microphone, or an instrument track for MIDI. Put on headphones, move the playhead to your start point and press R. Stop to keep the take.'
  if (/\b(collaborat|share|invite|together)/.test(s))
    return 'Start a session with Share and send the link privately. Both musicians can edit and play notes. Each browser controls its own playback. Save a project copy before closing the room.'
  if (/\b(quantiz|quantis|timing|swing)/.test(s))
    return 'Quantizing snaps notes to a grid. Try “quantize to 1/16” for tight timing or “add swing” for a bouncing feel.'
  if (/\b(midi|keyboard)\b/.test(s))
    return 'MIDI records notes, timing and how hard you play. Select an instrument track, connect your keyboard in a browser with MIDI support, then record. You can fix individual notes in the piano roll later.'
  if (/\b(transpos|pitch|semitone|octave)/.test(s))
    return 'Transposing shifts every note by the same amount. An octave is 12 semitones. Select a clip and say “transpose down 2 semitones”.'
  if (/\b(reverb|delay)\b/.test(s))
    return 'Reverb gives a sound a sense of space. Delay makes distinct echoes. Try “set reverb to 20%” for a subtle room, or “make it dreamier” for both.'
  if (/\b(tempo|bpm)\b/.test(s))
    return (
      'This project runs at ' +
      p.bpm +
      ' beats per minute. Raise it for a faster pulse. Try “set tempo to 150”.'
    )
  if (/\b(chords?|scales?|key)\b/.test(s)) {
    const k = keyOf(p.key)
    return (
      'The project key is ' +
      p.key +
      '. Its scale is ' +
      k.degrees.map((n) => pitchNames[(k.root + n) % 12]).join(', ') +
      '. Try “write a chord progression” to build a new part.'
    )
  }
  if (/\b(ideas?|suggest|should|tips?|improve|inspiration)\b/.test(s))
    return trackRole(t) === 'drums'
      ? 'Try “make the drums punchier”, then “add a bassline” to give the groove a low end.'
      : t.instrument === 'audio'
        ? 'Try “add delay” on ' + t.name + ' for movement, then “add acoustic guitar” for contrast.'
        : 'Try “harmonize this” on ' +
          t.name +
          ' for a second voice, or “add a hyperpop beat” for a stronger pulse.'
  if (/\b(clip|track|selected|selection|this|notes?|playing|here)\b/.test(s)) return describe(p, t, c)
  if (/\b(help|commands?|can you do|getting started|start)\b/.test(s)) return guide
  return undefined
}

// Keep manually tuned notes when changing the correction style or switching it off.
export function changeTuning(
  previous: Tuning | undefined,
  key: string,
  mode: 'natural' | 'hard' | undefined,
  settings: Partial<Omit<Tuning, 'overrides'>>,
): Tuning {
  const defaults = mode || !previous ? defaultTuning(key, mode === 'hard') : previous
  return { ...previous, ...defaults, enabled: true, ...settings }
}

function tune(
  s: string,
  p: Project,
  track: Track,
  clip: Clip | undefined,
  key?: string,
): AssistantReply | undefined {
  if (
    !/\b(auto[ -]?tun(?:e|ed|ing)?|(?:re|hard[ -]?)?tun(?:e|ing)|pitch[ -]?(?:correct(?:ion)?|fix|repair)|(?:correct|repair|fix|tighten)\b.*\bpitch|(?:fix|correct).*singing|sing in key|in tune|snap.*(?:key|scale))\b/.test(
      s,
    )
  )
    return
  const audio = (clip ? [clip] : track.clips).filter((c) => c.audio)
  if (!audio.length)
    return {
      message:
        'Choose an audio clip with one singer or a solo instrument. For MIDI, try “transpose this to A minor”.',
    }
  const enabled = !/\b(off|remove|disable|bypass|stop|undo|no)\b/.test(s)
  const hard =
    /\b(hard|hardtune|hardcore|hyper[ -]?pop|fast|instant|robotic|aggressive|extreme|maximum)\b/.test(s)
  const natural = /\b(natural(?:ly)?|gentle|gently|soft|subtle|light|smooth)\b/.test(s)
  const speed = s.match(/(\d+(?:\.\d+)?)\s*(?:ms|milliseconds?)/)
  const amount = s.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)/)
  const settings: Partial<Tuning> = { enabled }
  if (key) {
    const requested = defaultTuning(key)
    settings.root = requested.root
    settings.scale = requested.scale
  }
  if (s.includes('chromatic')) settings.scale = 'chromatic'
  if (amount) settings.strength = clamp(+amount[1] / 100, 0, 1)
  if (speed) settings.speed = clamp(+speed[1], 0, 250)
  for (const c of audio)
    c.tuning = changeTuning(c.tuning, p.key, hard ? 'hard' : natural ? 'natural' : undefined, settings)
  const tuning = audio[0].tuning!
  const scale = tuning.scale === 'chromatic' ? 'chromatic' : pitchNames[tuning.root] + ' ' + tuning.scale
  const target = clip?.name || track.name
  const message = enabled
    ? 'Set ' +
      target +
      ' to ' +
      scale +
      ' pitch correction at ' +
      Math.round(tuning.strength * 100) +
      '% strength with ' +
      tuning.speed +
      ' ms retuning.'
    : 'Turned off pitch correction on ' + target + '. Your manual pitch edits are still saved.'
  return { project: p, selection: selectionOf(track, clip), message }
}

function equalize(s: string, track: Track): string | undefined {
  if (/\b(?:high|low)[ -]?(?:cut|pass|shelf)\b|\bfilter\b/.test(s)) return
  if (!/\b(eq|equaliz\w*|equalis\w*|boost|cut|treble|lows?|mids?|highs?|low end|top end)\b/.test(s)) return
  const band = /\b(highs?|treble|top end)\b/.test(s)
    ? 'eqHigh'
    : /\b(mids?|midrange)\b/.test(s)
      ? 'eqMid'
      : /\b(lows?|low end|bass)\b/.test(s)
        ? 'eqLow'
        : undefined
  if (!band || !/\b(boost|cut|eq|raise|lower|set|reduce|add|drop|increase|remove|decrease)\b/.test(s)) return
  const db = s.match(/([+-]?\d+(?:\.\d+)?)\s*(?:db|decibels?)\b/)
  const hz = s.match(/(\d+(?:\.\d+)?)\s*(k?)hz\b/)
  const amount = db ? +db[1] : 3
  const decrease = /\b(cut|lower|reduce|drop|remove|decrease)\b/.test(s)
  const relative = !/\b(set|to)\b/.test(s)
  track[band] = clamp((relative ? track[band] || 0 : 0) + (decrease ? -Math.abs(amount) : amount), -12, 12)
  if (hz && band === 'eqMid') track.eqFreq = clamp(+hz[1] * (hz[2] ? 1000 : 1), 200, 6000)
  return (
    'Set the ' +
    { eqLow: 'lows', eqMid: 'mids', eqHigh: 'highs' }[band] +
    ' on ' +
    track.name +
    ' to ' +
    round(track[band]) +
    ' dB' +
    (hz && band === 'eqMid' ? ' at ' + track.eqFreq + ' Hz' : '') +
    '.'
  )
}

const fxAliases: Partial<Record<FxType, string[]>> = {
  compressor: ['compress', 'compression'],
  limiter: ['limiting'],
  gate: ['gate'],
  deesser: ['de esser', 'de ess', 'deess', 'tame sibilance'],
  bitcrusher: ['bit crush', 'bit crusher', 'bitcrush', 'bit crushing'],
  chorus: ['chorus'],
  parallel: ['parallel compression'],
  stutter: ['stutter', 'beat repeater', 'glitch effect'],
  pingpong: ['pingpong', 'ping pong delay'],
  robot: ['robot voice'],
  filter: ['bandpass filter', 'low pass', 'high pass', 'lowpass', 'highpass'],
  reverb: ['large hall'],
  tilt: ['tilt'],
  autopan: ['autopan'],
  ringmod: ['ringmod'],
  stereo: ['stereo widener', 'widen the stereo image'],
  pitch: ['pitch shift effect'],
  eq: ['eq', 'equalizer', 'equaliser'],
  wavefold: ['wavefold'],
  fuzz: ['fuzz'],
  telephone: ['phone effect'],
  transient: ['transient shaping'],
}
const wordsOf = (s: string) =>
  normalize(s)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const hasWords = (text: string, name: string) => (' ' + text + ' ').includes(' ' + name + ' ')
const fxNames = fxTypes
  .flatMap((type) =>
    [wordsOf(fxCatalog[type].name), ...(fxAliases[type] || [])].map((name) => ({ type, name })),
  )
  .sort((a, b) => b.name.length - a.name.length)
function effectParams(s: string, type: FxType) {
  const params: Record<string, number> = {}
  for (const [key, def] of Object.entries(fxCatalog[type].params)) {
    if (def.labels) {
      const index = def.labels.findIndex(
        (label) => s.includes(label.toLowerCase()) && (label.length > 4 || !/1\/\d+ [td]\b/.test(s)),
      )
      if (index >= 0) params[key] = index
      continue
    }
    const aliases = [key, def.name.toLowerCase().replace('-', '[ -]?')]
    const match = s.match(
      new RegExp(
        '\\b(?:' + aliases.join('|') + ')\\s*(?:of|to|at|=)?\\s*([+-]?\\d+(?:\\.\\d+)?)\\s*(k?hz)?',
        'i',
      ),
    )
    if (match) params[key] = Number(match[1]) * (match[2] === 'khz' ? 1000 : 1)
  }
  const bits = s.match(/(\d+)[ -]?bits?\b/)
  if (bits && type === 'bitcrusher') params.bits = +bits[1]
  const filter = s.match(/(high|low)[ -]?pass.*?(\d+(?:\.\d+)?)\s*(k?)hz/)
  if (filter && type === 'filter')
    params[filter[1] === 'high' ? 'low' : 'high'] = +filter[2] * (filter[3] ? 1000 : 1)
  return params
}

// Return a new chain to keep Undo, collaboration snapshots, and MCP edits independent.
export function editEffect(
  chain: Fx[],
  action: 'insert' | 'preset' | 'set' | 'bypass' | 'enable' | 'remove' | 'move',
  options: {
    id?: string
    type?: FxType
    preset?: string
    mix?: number
    params?: Record<string, number>
    position?: number
  },
): Fx[] {
  const next = chain.slice()
  const index = next.findIndex((fx) => fx.id === options.id)
  const current = next[index]
  const type = action === 'insert' ? options.type : current?.type
  if (action === 'preset') {
    next.push(...makeFxPreset(options.preset || ''))
  } else if (action === 'insert' || action === 'set') {
    if (!type) throw new Error('Choose an effect from the rack first.')
    for (const field of Object.keys(options.params || {}))
      if (!Object.hasOwn(fxCatalog[type].params, field))
        throw new Error('Unknown parameter for ' + fxCatalog[type].name + '.')
    const fx = makeFx(type, { ...current?.params, ...options.params }, options.mix ?? current?.mix)
    if (action === 'insert') next.splice(options.position ?? next.length, 0, fx)
    else next[index] = { ...fx, id: current.id, bypass: current.bypass }
  } else {
    if (!current) throw new Error('That effect isn’t in this rack.')
    if (action === 'move') {
      if (options.position === undefined) throw new Error('Choose a destination in the effect chain.')
      next.splice(index, 1)
      next.splice(options.position, 0, current)
    } else if (action === 'remove') next.splice(index, 1)
    else next[index] = { ...current, bypass: action === 'bypass' }
  }
  if (next.length > 16) throw new Error('This rack has room for 16 effects. Remove an insert first.')
  return next
}

function effectCommand(s: string, p: Project, track: Track): string | undefined {
  const master = /\b(master|mix bus|mastering|whole mix)\b/.test(s)
  const owner = master ? p : track
  const label = master ? 'the master' : track.name
  const rack = owner.fx || []
  const phrase = wordsOf(s)
  const preset = fxPresets.find(
    (item) =>
      hasWords(phrase, wordsOf(item.name)) && /\b(chain|rack|preset|effects?|fx|apply|load|use)\b/.test(s),
  )
  const suggested =
    /\b(polish|clean up|smooth out|process)\b.*\b(vocals?|voice|singing)\b|\bvocal chain\b/.test(s)
      ? 'vocal'
      : /\bmaster (it|this|my|the)|mix glue|mastering chain\b/.test(s)
        ? 'mix'
        : /\b(glitchy|glitchier|glitch it|glitch this)\b/.test(s)
          ? 'glitch'
          : undefined
  const chain = preset || fxPresets.find((item) => item.id === suggested)
  if (chain) {
    owner.fx = editEffect(rack, 'preset', { preset: chain.id })
    return (
      'Added ' +
      chain.name +
      ' to ' +
      label +
      ' with ' +
      chain.chain.map(([type]) => fxCatalog[type].name).join(', ') +
      '.'
    )
  }
  const off = /\b(bypass|disable|turn off|switch off)\b/.test(s)
  const on = /\b(enable|unbypass|turn on|switch on)\b/.test(s)
  const remove = /\b(remove|clear|delete|take off)\b/.test(s)
  if ((off || on || remove) && /\b(all )?(effects|inserts|fx|chain|rack)\b/.test(s)) {
    if (!rack.length) return 'There are no inserts on ' + label + '.'
    owner.fx = remove ? [] : rack.map((f) => ({ ...f, bypass: off }))
    return (remove ? 'Removed' : off ? 'Bypassed' : 'Enabled') + ' all inserts on ' + label + '.'
  }
  const slot = s.match(
    /\b(?:insert|slot|effect)\s*#?\s*(\d+)\b|\b(first|second|third|last) (?:insert|effect)\b/,
  )
  const index = slot?.[1]
    ? Number(slot[1]) - 1
    : slot?.[2]
      ? ['first', 'second', 'third'].indexOf(slot[2])
      : -1
  const selected = slot ? rack[slot[2] === 'last' ? rack.length - 1 : index] : undefined
  if (slot && !selected) return 'That insert isn’t in the rack on ' + label + '.'
  const explicit =
    /\b(insert|effect|plugin|rack|chain|fx|mix|bypass|remove|add|put|apply|place|use|enable|disable|set|turn|adjust|change)\b/.test(
      s,
    )
  const named = fxNames.find(({ name }) => hasWords(phrase, name))
  const direct = fxTypes.find(
    (type) => hasWords(phrase, type) && /\b(insert|plugin|fx|master|effect)\b/.test(s),
  )
  const type = selected?.type || named?.type || direct
  if (!type) return
  if (!explicit && !slot && !/\b(telephone|robot|compress|de-ess|bitcrush|delay|mix|glitch effect)\b/.test(s))
    return
  if (
    !named &&
    !slot &&
    ['bass', 'pitch', 'reverse'].includes(type) &&
    !/\b(insert|plugin|fx|effect)\b/.test(s)
  )
    return
  if (/\b(write|compose|generate|build)\b/.test(s) || /\b(verse|chorus section|pre chorus)\b/.test(s)) return
  const existing = selected || rack.find((f) => f.type === type)
  const move = /\bmove\b/.test(s) ? s.match(/\bto (?:position |slot |insert )?(\d+)\b/) : null
  const params = effectParams(s, type)
  const mix =
    s.match(/\bmix (?:to |of |at )?(\d+(?:\.\d+)?)\s*%?/) ||
    s.match(/(\d+(?:\.\d+)?)\s*%\s*(?:mix|wet)\b/) ||
    (!Object.keys(params).length ? s.match(/(?:\bat |\bto |\bwith )(\d+(?:\.\d+)?)\s*%/) : null)
  const action = off
    ? 'bypass'
    : on
      ? 'enable'
      : remove
        ? 'remove'
        : move
          ? 'move'
          : existing && !/\b(another|second|insert|add)\b/.test(s)
            ? 'set'
            : 'insert'
  if (action === 'set' && !mix && !Object.keys(params).length && existing) {
    if (!existing.bypass)
      return (
        fxCatalog[type].name +
        ' is already active on ' +
        label +
        '. Try “set ' +
        fxCatalog[type].name +
        ' mix to 30%”.'
      )
    owner.fx = editEffect(rack, 'enable', { id: existing.id })
    return 'Enabled ' + fxCatalog[type].name + ' on ' + label + '.'
  }
  owner.fx = editEffect(rack, action, {
    type,
    id: action === 'insert' ? undefined : existing?.id,
    mix: mix ? +mix[1] / 100 : undefined,
    params,
    position: move ? Math.max(0, +move[1] - 1) : undefined,
  })
  const verb = {
    insert: 'Added',
    set: 'Adjusted',
    bypass: 'Bypassed',
    enable: 'Enabled',
    remove: 'Removed',
    move: 'Moved',
  }[action]
  const updated = action === 'insert' ? owner.fx.at(-1) : owner.fx.find((f) => f.id === existing?.id)
  return (
    verb +
    ' ' +
    fxCatalog[type].name +
    ' on ' +
    label +
    (updated && mix ? ' at ' + round(updated.mix * 100) + '% mix' : '') +
    '.'
  )
}

export const libraryKinds = ['loop', 'preset', 'instrument', 'effect', 'chain'] as const
export type LibraryKind = (typeof libraryKinds)[number]
interface Entry {
  id: string
  name: string
  category: string
  tags: string[]
  pack?: string
}
const library: Record<LibraryKind, Entry[]> = {
  loop: loops,
  preset: presets,
  instrument: catalog.map((item) => ({
    id: String(item.program),
    name: item.name,
    category: item.family,
    tags: [item.instrument],
  })),
  effect: fxTypes.map((id) => ({
    id,
    name: fxCatalog[id].name,
    category: fxCatalog[id].category,
    tags: [id, ...(fxAliases[id] || [])],
  })),
  chain: fxPresets.map(({ id, name, chain }) => ({
    id,
    name,
    category: 'FX',
    tags: [id, ...chain.map(([type]) => type)],
  })),
}
const searchable = (text: string) =>
  wordsOf(text)
    .replace(/\b(drums?|beats?)\b/g, 'drums')
    .replace(/\bhyper pop\b/g, 'hyperpop')
    .replace(/\blo fi\b/g, 'lofi')
    .replace(/\bhip hop\b/g, 'hiphop')
    .replace(/\bsaxophone\b/g, 'sax')
    .replace(/\b(bass line|bassline)\b/g, 'bass')
const index = Object.fromEntries(
  libraryKinds.map((kind) => [
    kind,
    library[kind].map((item) => ({
      item,
      name: searchable(item.name),
      terms: searchable([item.name, item.pack, item.category, ...item.tags].join(' ')),
    })),
  ]),
) as Record<LibraryKind, { item: Entry; name: string; terms: string }[]>
const ignoreSearch = new Set(
  'a an and any are available can could you in for me on give add place put choose track find use switch load insert change apply set show list get like would what which do have there your from the at this to with we library sample sampled midi sound sounds loop loops preset presets instrument instruments effect effects fx chain chains synths please try suggest recommend of something track or i my'.split(
    ' ',
  ),
)
export function searchSounds(kind: LibraryKind, query: string): Entry[] {
  const phrase = searchable(query.replace(/\b(?:bar|track)\s*#?\s*\d+\b|\d+\s*bars?\b/g, ''))
  const tokens = phrase.split(' ').filter((word) => word && !ignoreSearch.has(word))
  const matches = index[kind]
    .map(({ item, name, terms }) => {
      const exact = name.length > 1 && hasWords(phrase, name)
      const score = tokens.reduce(
        (total, term) => total + (hasWords(terms, term) ? 2 : terms.includes(term) ? 1 : 0),
        0,
      )
      return { item, score: exact ? 100 + name.length : score }
    })
    .filter((row) => !tokens.length || row.score >= tokens.length)
    .sort((a, b) => b.score - a.score)
  return matches.filter((row) => row.score >= 2 * tokens.length).map((row) => row.item)
}

const sampleNames: [string, number][] = [
  ...catalog.map((item) => [wordsOf(item.name), item.program] as [string, number]),
  ['grand piano', 0],
  ['electric piano', 4],
  ['rhodes', 4],
  ['organ', 16],
  ['nylon guitar', 24],
  ['steel guitar', 25],
  ['electric guitar', 27],
  ['slap bass', 36],
  ['synth bass', 38],
  ['harp', 46],
  ['string ensemble', 48],
  ['choir', 52],
  ['sax', 65],
  ['saxophone', 65],
  ['alto saxophone', 65],
  ['tenor saxophone', 66],
  ['flutes', 73],
  ['bells', 14],
  ['violins', 134],
  ['violas', 135],
  ['cellos', 136],
  ['string section', 130],
  ['short strings', 131],
  ['spiccato', 131],
  ['pizzicato', 132],
  ['upright piano', 129],
  ['classical guitar', 24],
  ['upright bass', 32],
  ['double bass', 43],
  ['picked bass', 34],
  ['brass section', 147],
  ['brass stabs', 148],
]
sampleNames.sort(([a], [b]) => b.length - a.length)
function sampleOf(s: string) {
  const phrase = wordsOf(s)
  const matched = sampleNames.find(([name]) => hasWords(phrase, name))
  if (matched) return catalog[richest(matched[1])]
  if (/\b(piano|keys)\b/.test(s)) return catalog[richest(0)]
  if (/\bguitar\b/.test(s)) return catalog[richest(24)]
  if (/\bbass\b/.test(s)) return catalog[richest(33)]
  if (/\bstrings\b/.test(s)) return catalog[richest(48)]
  if (/\bbrass\b/.test(s)) return catalog[richest(61)]
}

export function loadSound(
  p: Project,
  selection: Selection,
  start: number,
  kind: 'instrument' | 'preset' | 'loop',
  id: string,
): AssistantReply {
  if (kind === 'loop') {
    const loop = loops.find((item) => item.id === id)
    if (!loop) return { message: 'Choose a MIDI loop in the library.' }
    if (p.tracks.length >= 128) return { message: 'Track limit reached.' }
    const track = loopTrack(loop, p, start)
    return {
      project: { ...p, tracks: [...p.tracks, track] },
      selection: selectionOf(track, track.clips[0]),
      message:
        'Added ' +
        loop.name +
        ' from ' +
        loop.pack +
        ' at bar ' +
        round(meter(p).barsAt(start) + 1) +
        '. The MIDI follows ' +
        p.key +
        ' at ' +
        p.bpm +
        ' BPM.',
    }
  }
  const i = p.tracks.findIndex((t) => t.id === selection.trackId)
  const track = p.tracks[i]
  if (!track || track.instrument === 'audio' || track.sampler)
    return {
      message:
        'Select a MIDI instrument track to change its sound. You can also ask to add a new instrument part.',
    }
  const preset = presets.find((item) => item.id === id)
  const patch = catalog.find((item) => String(item.program) === id)
  const sound =
    kind === 'preset'
      ? preset && presetTrack(preset, i)
      : patch && { instrument: patch.instrument, program: patch.program, name: patch.name }
  if (!sound) return { message: 'Choose a sound from the library.' }
  const next = {
    ...track,
    ...sound,
    orbit: 'orbit' in sound ? sound.orbit : undefined,
    monk: 'monk' in sound ? sound.monk : undefined,
    plugin: undefined,
    macroX: 'macroX' in sound ? sound.macroX : undefined,
    macroY: 'macroY' in sound ? sound.macroY : undefined,
    id: track.id,
    name: track.name,
    color: track.color,
    clips: track.clips,
    pan: track.pan,
    mute: track.mute,
    solo: track.solo,
    volume: track.volume,
    automation: track.automation,
    fx: track.fx,
  }
  if (kind === 'preset' && sound.program === undefined) delete next.program
  return {
    project: { ...p, tracks: p.tracks.map((t) => (t === track ? next : t)) },
    selection,
    message: 'Switched ' + track.name + ' to ' + sound.name + ' and kept the MIDI notes and mix levels.',
  }
}

function browse(s: string): string | undefined {
  const kind: LibraryKind | undefined = /\b(chains?|fx presets?)\b/.test(s)
    ? 'chain'
    : /\b(effects?|fx|plugins?)\b/.test(s)
      ? 'effect'
      : /\bloops?\b/.test(s)
        ? 'loop'
        : /\bpresets?\b/.test(s)
          ? 'preset'
          : /\b(instruments?|samples?|sounds?)\b/.test(s)
            ? 'instrument'
            : undefined
  if (!kind) return
  const items = searchSounds(kind, s)
  if (!items.length)
    return 'I couldn’t find that sound. Try “show me hyperpop loops”, “list piano presets” or “show instruments”.'
  const example = {
    instrument: 'use ',
    loop: 'add the loop ',
    preset: 'use preset ',
    chain: 'apply the chain ',
    effect: 'insert ',
  }
  return (
    'Try ' +
    items
      .slice(0, 5)
      .map((item) => item.name)
      .join(', ') +
    '. Ask me to “' +
    example[kind] +
    items[0].name +
    '”.'
  )
}

// Only this interpreter writes changes. All edits operate on a private project copy.
function edit(s: string, p: Project, selection: Selection, beat: number): AssistantReply | undefined {
  const reply = (message: string) => ({ message })
  if (/\b(don't|dont|do not|never|without)\b/.test(s)) return undefined
  const destination = clipDestination(s)
  if (typeof destination === 'string') return reply(destination)
  if (destination) {
    const source = p.tracks.find((t) => t.id === selection.trackId)
    const clip = source && selectClip(source, selection)
    if (!source || !clip) return reply('Select the clip you want to copy first.')
    const number = destination[1].match(/\d+/)
    const fresh = /^(new|another|different)/.test(destination[1])
    const dest = fresh
      ? { ...source, id: uid(), name: source.name.slice(0, 245) + ' copy', clips: [] as Clip[] }
      : number
        ? p.tracks[Number(number[0]) - 1]
        : p.tracks.find((t) => trackRole(t) === role(destination[1]))
    if (!dest || dest === source)
      return reply('Pick a different existing track, or say “copy this onto a new track”.')
    if (dest.clips.length >= 2048 || (fresh && p.tracks.length >= 128)) return reply('Project limit reached.')
    if ((dest.instrument === 'audio') !== !!clip.audio)
      return reply('Choose another ' + (clip.audio ? 'audio' : 'instrument') + ' track for that part.')
    if (
      !fresh &&
      dest.clips.some((c) => c.start < clip.start + clip.duration && clip.start < c.start + c.duration)
    )
      return reply('That spot on ' + dest.name + ' is occupied. Try “copy this onto a new track”.')
    const copy = cloneClip(clip)
    if (fresh) p.tracks.push(dest)
    dest.clips.push(copy)
    const next = selectionOf(dest, copy)
    const shift = s.replace(destination[0], '')
    if (/\btranspose\b/.test(shift) && !/\b(up|down|octaves?|semitones?|fifth|third|to)\b|\d/.test(shift))
      return reply('How far should the copy move? Try “transpose this up 3 semitones onto a new track”.')
    if (/\b(transpose|up|down|semitones?|octave)\b/.test(shift)) {
      const result = edit('transpose this ' + shift, p, next, beat)
      if (!result?.project) return result
      return { ...result, message: 'Copied to ' + dest.name + '. ' + result.message }
    }
    return {
      project: p,
      selection: next,
      message: 'Copied ' + clip.name + ' to ' + dest.name + ' at the same position.',
    }
  }
  const trackNumber = s.match(/\btrack\s*#?\s*(\d+)\b/)
  const target = p.tracks.find((track) => track.id === selection.trackId) || p.tracks[0]
  const named = [...p.tracks]
    .sort((a, b) => b.name.length - a.name.length)
    .find(
      (track) => track.name.trim().length > 1 && (' ' + s + ' ').includes(' ' + normalize(track.name) + ' '),
    )
  const instrument = role(s.replace(/\d+\s*beats?\b/g, ''))
  const implied = instrument && p.tracks.find((track) => trackRole(track) === instrument)
  const t = trackNumber
    ? p.tracks[Number(trackNumber[1]) - 1]
    : named || (s.match(/\b(this|selected|current|it)\b/) ? target : implied || target)
  if (!t) return reply('Select a track first. Track numbers start at 1.')
  const c =
    /\b(entire|whole|all|every)\b/.test(s) || trackNumber || (named && !/\b(clip|this)\b/.test(s))
      ? undefined
      : selectClip(t, selection)
  const clips = c ? [c] : t.clips
  const visibleMidi = (clip: Clip) => clip.notes.some((n) => n.start < passLength(clip))
  const label = c?.name || t.name
  const done = (message: string, next: Selection = selectionOf(t, c)) => ({
    message,
    project: p,
    selection: next,
  })
  const noClip = () => reply('Select a clip with notes or audio first.')
  const noMidi = () => reply('That works on MIDI notes. Select an instrument clip or ask me to add a melody.')
  if (
    /^(?:please |(?:can|could) you )?(?:show|list|find|search|what|which|suggest|recommend|give me (?:some )?options)\b/.test(
      s,
    )
  ) {
    if (
      /\b(active|using|on this|in (?:the|my) rack|on (?:my|the|track)|selected|current)\b/.test(s) &&
      /\b(effects|inserts|fx)\b/.test(s)
    ) {
      const inserts = (s.includes('master') ? p : t).fx || []
      return reply(
        inserts.length
          ? 'In order, ' +
              inserts.map((fx) => fxCatalog[fx.type].name + (fx.bypass ? ' (bypassed)' : '')).join(', ') +
              '.'
          : 'No insert effects here yet. Try “add a compressor”.',
      )
    }
    if (
      /\b(instrument|sound|preset)\b/.test(s) &&
      /\b(selected|playing|active|using|current|this|on (the |my )?track)\b/.test(s)
    ) {
      const source =
        t.monk?.name ||
        t.orbit?.name ||
        t.sampler?.name ||
        (t.program !== undefined ? catalog[t.program]?.name : t.instrument)
      return reply(
        t.name +
          ' uses ' +
          source +
          '. ' +
          (t.instrument === 'audio'
            ? 'Try “tune the vocals”.'
            : 'Try “use violin” to change the sound and keep the notes.'),
      )
    }
    const list = browse(s)
    if (list) return reply(list)
  }
  if (
    /^(what|where|why|explain|how|help|tips?|suggest|describe|tell me|analy[sz]e|give me (an idea|tips))\b/.test(
      s,
    )
  ) {
    const info = explain(s, p, t, c)
    return info ? reply(info) : undefined
  }
  const special = conduct(s, p, beat) ?? mixCommand(s, p, t)
  if (special) return special.ok ? done(special.message, selection) : reply(special.message)
  const grid = meter(p)
  const down =
    /\b(down|lower|lowered|below|less|decrease|reduce|remove|slower|slow|quieter|softer|quieten|soften|cut|off)\b/.test(
      s,
    )
  const direction = down ? -1 : 1
  const amountText = s.replace(/\b(?:track|bar)\s*#?\s*\d+\b|\b808\b/g, '')
  const amount = amountText.match(/[+-]?\d+(?:\.\d+)?/)?.[0]
  const number = amount ? Number(amount) : undefined
  if (number !== undefined && !Number.isFinite(number)) return reply('Please choose a smaller number.')
  const amount01 = (fallback: number) =>
    number === undefined ? fallback : number / (Math.abs(number) > 1 || s.includes('%') ? 100 : 1)
  const global = /\b(song|project|everything|all tracks|every track|entire mix)\b/.test(s)
  const bar = s.match(/\bbar\s*(\d+)\b/)
  const start = bar
    ? grid.start(clamp(Number(bar[1]) - 1, 0, 999))
    : (selectClip(target, selection)?.start ?? grid.floor(beat))
  if (start > 32768) return reply('Choose an earlier bar.')
  const bars = clamp(Number(s.match(/(\d+)\s*bars?\b/)?.[1]) || 4, 1, 16)
  const toKey = s.match(
    /\b(?:to|into|key of|in)\s+([a-g](?:#|b)?(?:\s*(?:maj(?:or)?|min(?:or)?|m))?)(?![\da-z#])/,
  )
  const vocalTarget =
    instrument === 'audio' && implied && !trackNumber && t.instrument !== 'audio' ? implied : t
  const tuned = tune(
    s,
    p,
    vocalTarget,
    vocalTarget === t ? c : undefined,
    toKey ? keyOf(toKey[1], keyOf(p.key).minor).name : undefined,
  )
  if (tuned) return tuned
  if (/\b(add|set|create|put|insert|mark|place)\b.*\bmarker\b/.test(s)) {
    if ((p.markers?.length || 0) >= 1024) return reply('Marker limit reached.')
    const text = s
      .replace(/^.*?\bmarker\b\s*(?:called |named |for )?/, '')
      .replace(/(?:at|on|in)?\s*bar\s*\d+/g, '')
      .replace(/["“”]/g, '')
      .trim()
    const name = text
      ? text[0].toUpperCase() + text.slice(1, 80)
      : 'Section ' + ((p.markers?.length || 0) + 1)
    p.markers = [...(p.markers || []), { id: uid(), name, beat: start, color: t.color }].sort(
      (a, b) => a.beat - b.beat,
    )
    return done('Marked ' + name + ' at bar ' + round(meter(p).barsAt(start) + 1) + '.', selection)
  }
  const loopRange = s.match(/\bloop\b(?: from)?(?: bars?)? (\d+) *(?:through|to|until|–|-) *(?:bar )?(\d+)\b/)
  if (loopRange) {
    if (+loopRange[1] < 1 || +loopRange[2] < +loopRange[1] || grid.start(+loopRange[2]) > 32768)
      return reply('Choose a valid bar range, like “loop bars 5 to 8”.')
    p.loopStart = grid.start(+loopRange[1] - 1)
    p.loopEnd = grid.start(+loopRange[2])
    return done(
      'Set the loop range to bars ' +
        loopRange[1] +
        ' through ' +
        loopRange[2] +
        '. Turn on Loop to repeat that section.',
      selection,
    )
  }
  const pointed =
    trackNumber ||
    named ||
    /\b(on|for|to) (?:the |my )?(?:vocals?|piano|bass|guitar|drums?|lead|synth|audio|pad)\b/.test(s)
  const replacement = pointed ? t : target
  const use = selectionOf(replacement, selectClip(replacement, selection))
  const loopRequest =
    /\bloop\b/.test(s) &&
    /\b(add|insert|bring|pick|pull|library|use|load|drop|try|give me|new|import|find|place)\b/.test(s) &&
    !/\b(chain|preset|effect|fx)\b/.test(s)
  if (loopRequest) {
    const loop = searchSounds('loop', s)[0]
    if (loop) return loadSound(p, selection, start, 'loop', loop.id)
    if (s.includes('library'))
      return reply('No exact match. Try “show me drum loops” or “show me guitar loops”.')
  }
  const eqTarget = pointed ? t : target
  const eq = equalize(s, eqTarget)
  if (eq) return done(eq, use)
  if (
    instrument &&
    !implied &&
    !named &&
    !trackNumber &&
    /\b(to|on|for) (?:the |my )?(?:vocals?|piano|bass|guitar|drums?|lead|synth|audio|pad)\b/.test(s) &&
    /\b(compressor|compression|limiter|eq|effects?|fx|chorus|bitcrusher|delay|reverb|drive)\b/.test(s)
  )
    return reply('I couldn’t find that instrument. Choose the target clip or include a track number.')
  const effectTarget =
    /\b(on|to|for|compress|polish|clean up|process|make|give)\b.*\b(vocals?|voice|singer|singing|drums?|bass|piano|pad|guitar|lead)\b/.test(
      s,
    ) || pointed
      ? t
      : target
  const prior = effectTarget.fx,
    masterRack = p.fx
  try {
    const fx = effectCommand(s, p, effectTarget)
    if (fx)
      return prior !== effectTarget.fx || masterRack !== p.fx
        ? done(fx, selectionOf(effectTarget, selectClip(effectTarget, selection)))
        : reply(fx)
  } catch (error) {
    return reply(error instanceof Error ? error.message : 'I couldn’t edit the effects rack.')
  }
  const changeSound =
    /\b(switch|change|turn|replace|set|use|load|pick|apply|choose|try|make this|make it|play this|swap)\b/.test(
      s,
    )
  if (/\bpreset\b/.test(s) && !/\bfx\b/.test(s)) {
    const preset = searchSounds('preset', s)[0]
    return preset
      ? loadSound(p, use, start, 'preset', preset.id)
      : reply('I couldn’t find that preset. Try “show me lead presets”.')
  }
  const sample = sampleOf(s)
  const normalized = wordsOf(s)
  const specific =
    sample &&
    (sampleNames.some(([name]) => hasWords(normalized, name)) || /\b(sampled|real|instrument)\b/.test(s))
  if (
    sample &&
    changeSound &&
    (specific ||
      /\b(?:to|like|use|choose|into) (?:a |an |the )?(?:piano|keys|guitar|bass|brass|strings)\b/.test(s)) &&
    !/\b(transpose|pan|volume|mute|solo|reverb|delay|drive|quieter|louder|tempo|cutoff|pitch|eq|tune|octave|semitones?|bpm)\b/.test(
      s,
    )
  ) {
    const selected = trackNumber || /\b(on|for) (the |my )?/.test(s) ? replacement : target
    return loadSound(
      p,
      selectionOf(selected, selectClip(selected, selection)),
      start,
      'instrument',
      String(sample.program),
    )
  }
  const genre =
    /\b(hyper[ -]?pop|acoustic|jazz|trap|lo[ -]?fi|hip[ -]?hop|rock|house|techno|pop|edm|metal|punk|disco|trance|drill|bossa|dembow|reggaeton|afrobeats?|funk|breakbeat|dnb|drum and bass)\b/.test(
      s,
    )
  const music =
    /\b(chords?|progression|part|melody|beat|pattern|riff|hook|track(?!\s*#?\d)|arp|bassline|backing|groove)\b/.test(
      s,
    )
  const compose =
    /\b(add|write|give me|generate|build|create|compose|lay|drop|new|need|want|try|put|insert|throw|layer|start|make (a|an|some|me|another))\b/.test(
      s,
    )
  if (!compose && /\b(turn|make|into|sound|feel|vibe|style)\b/.test(s)) {
    if (/\bhyper[ -]?pop\b/.test(s)) {
      if (t.instrument === 'audio' && /\b(vocals?|voice|singing|vox)\b/.test(s)) {
        const vocal = tune('hard tune', p, t, c)
        if (!vocal?.project) return vocal
        t.delay = 0.18
        t.reverb = 0.17
        t.drive = 0.13
        return done(
          'Added hard pitch correction in ' + p.key + ' with short echoes and light drive on ' + label + '.',
        )
      }
      Object.assign(t, {
        wave: 'sawtooth',
        attack: 0.005,
        decay: 0.16,
        sustain: 0.63,
        release: 0.28,
        cutoff: 15600,
        drive: 0.27,
        reverb: 0.19,
        delay: trackRole(t) === 'drums' ? 0.045 : 0.22,
        detune: 5,
      })
      return done('Gave ' + t.name + ' a hyperpop sound with crisp highs, drive and a short echo.')
    }
    if (/\b(lo[ -]?fi|acoustic)\b/.test(s)) {
      const acoustic = s.includes('acoustic')
      const guitar = acoustic && t.instrument !== 'audio' && t.instrument !== 'drums'
      if (guitar) {
        t.instrument = 'guitar'
        if (t.program !== undefined) t.program = richest(24)
      }
      Object.assign(t, {
        cutoff: acoustic ? 11000 : 2500,
        drive: acoustic ? 0.02 : 0.15,
        reverb: 0.22,
        delay: 0.045,
        detune: 0,
      })
      return done(
        guitar
          ? 'Kept the notes on ' + t.name + ' and switched its sound to acoustic guitar.'
          : acoustic
            ? 'Reduced effects and added a little room sound on ' + t.name + '.'
            : 'Rolled off the highs and added soft drive to ' + t.name + '.',
      )
    }
  }
  const arrangement =
    genre &&
    /\b(song|loop|backing track|arrangement|groove)\b/.test(s) &&
    compose &&
    !/\b(drums?|bassline|beat)\b/.test(s)
  const newPart =
    (instrument || music || genre || specific) &&
    compose &&
    !/\b(delay|reverb|echo|drive|distortion|swing|punch|volume|harmon(y|ies)|semitones?|octaves?)\b.*\b(to|on|for|of)\b/.test(
      s,
    )
  const contextual = s.replace(
    /\b(to|for|over|under|behind|alongside|with) (this|it|the selected)( clip| track)?\b/g,
    '',
  )
  if (
    arrangement ||
    (newPart &&
      !/\b(this|it|selected|transpose|copy|duplicate|replace|a solo|harmon(y|ies)|third|fifth|layer this)\b/.test(
        contextual,
      ))
  ) {
    const chords = /\b(chords?|progression)\b/.test(s)
    const kind =
      specific && sample
        ? sample.instrument
        : instrument && instrument !== 'audio'
          ? instrument
          : chords
            ? 'piano'
            : genre
              ? 'drums'
              : t.instrument === 'audio'
                ? 'lead'
                : t.instrument
    if (instrument === 'audio' && !specific)
      return reply('Record or import the sound first. I can then reverse it, shift pitch or add effects.')
    const parts: Instrument[] = arrangement
      ? ['drums', 'bass', s.includes('acoustic') ? 'guitar' : s.includes('jazz') ? 'piano' : 'pad', 'lead']
      : [kind]
    if (p.tracks.length + parts.length > 128) return reply('Track limit reached.')
    const key = toKey ? keyOf(toKey[1], keyOf(p.key).minor).name : p.key
    const tracks = parts.map((voice, i) => {
      const track = makeTrack(voice, p.tracks.length + i)
      if (voice === 'drums') Object.assign(track, bundledKit())
      if (specific && sample && !arrangement) {
        Object.assign(track, naturalSound(sample.program), {
          program: sample.program,
        })
        track.name = sample.name
      }
      const style = arrangement ? s + (i === 2 ? ' chords' : i === 3 ? ' melody' : '') : s
      track.clips = [makePattern(track, { ...p, key }, start, bars, style)]
      if (/bright/.test(s)) track.cutoff = 16000
      if (/dark|warm|mellow/.test(s)) track.cutoff = 3000
      if (/reverb|dream|lush|ambient/.test(s)) track.reverb = 0.47
      if (/delay|echo|dream/.test(s)) track.delay = 0.25
      if (/drive|distort|crunch|punch/.test(s)) track.drive = 0.32
      return track
    })
    p.tracks.push(...tracks)
    const names = tracks.map((track) => track.name).join(', ')
    return done(
      'Added ' + bars + ' bars of ' + names + ' in ' + key + ' at bar ' + round(1 + grid.barsAt(start)) + '.',
      selectionOf(tracks[0], tracks[0].clips[0]),
    )
  }

  if (/\b(tempo|faster|slower|speed up|slow down|speed it up|slow it down)\b|\d\s*bpm/.test(s)) {
    const relative =
      /\b(by|faster|slower|speed|slow|increase|decrease|raise|lower)\b|[+-]\d/.test(s) && !s.includes(' to ')
    if (!relative && !number) return reply('The current tempo is ' + p.bpm + ' BPM. Try “set tempo to 145”.')
    p.bpm = Math.round(clamp(relative ? p.bpm + (number ?? 10) * direction : number!, 20, 400))
    return done('Set the project tempo to ' + p.bpm + ' BPM.', selection)
  }

  if (
    instrument &&
    !implied &&
    !named &&
    !trackNumber &&
    !global &&
    !/\b(this|it|current|selected|all|every|key)\b/.test(s) &&
    /\b(mute|unmute|solo|unsolo|louder|softer|quieter|volume|pan|transpose|reverb|drive|delay)\b/.test(s)
  )
    return reply('I couldn’t find that instrument. Choose the target clip or include a track number.')

  const keyChange = /\b(key|rekey)\b/.test(s) && !!toKey
  if (
    /\b(transpose|transposing|pitch|semitones?|octaves?|half steps?)\b/.test(s) ||
    keyChange ||
    /\b(shift|move|take|bring)\b.*\b(higher|lower|up|down)\b/.test(s)
  ) {
    const all = global || (keyChange && !/\b(this|selected|clip|track)\b/.test(s))
    const current = keyOf(p.key)
    const next = toKey ? keyOf(toKey[1], current.minor) : undefined
    const amount = /\b(fifth|5th)\b/.test(s)
      ? 7
      : /\b(third|3rd)\b/.test(s)
        ? 4
        : (number ?? (/\boctaves?\b/.test(s) ? 1 : undefined))
    if (!next && amount === undefined && !/\b(up|down|higher|lower)\b/.test(s))
      return reply('How far? Try “transpose up 3 semitones” or “transpose to A minor”.')
    const delta = next
      ? pitchClass(next.root - current.root + 6) - 6
      : clamp(Math.round((amount ?? 1) * (/\boctaves?\b/.test(s) ? 12 : 1)) * direction, -48, 48)
    // Session players follow the chord track, so they write their own parts in the new key.
    const follows = (c: Clip) => !!c.player && !!p.chords?.length
    const targets = all
      ? p.tracks
          .filter((tr) => trackRole(tr) !== 'drums')
          .flatMap((tr) => tr.clips.filter((c) => !follows(c)))
      : clips
    if (!all && !targets.length) return noClip()
    if (!all && t.instrument === 'drums')
      return reply('MIDI drum pitches select different kit sounds. Choose a melodic part to transpose.')
    for (const clip of targets) {
      if (clip.audio) clip.pitch = clamp((clip.pitch || 0) + delta, -12, 12)
      Object.assign(
        clip,
        mapPitches(clip, (value) => {
          const pitch = next ? shiftDegree(value, current, 0, next.minor) : value
          return clamp(pitch + delta, 0, 127)
        }),
      )
    }
    if (all && p.chords)
      p.chords = p.chords.map((c) => shiftChord(next ? changeMode(c, current, next) : c, delta))
    if (all)
      p.key =
        next?.name || pitchNames[pitchClass(current.root + delta)] + (current.minor ? ' minor' : ' major')
    if (all) p.tracks = refreshPlayers(p).tracks
    const change = next
      ? 'from ' + current.name + ' to ' + next.name
      : (delta < 0 ? 'down ' : 'up ') + Math.abs(delta) + (Math.abs(delta) === 1 ? ' semitone' : ' semitones')
    return done(
      'Transposed ' +
        (all ? 'the non-drum parts' : label) +
        ' ' +
        change +
        '.' +
        (targets.some((clip) => clip.audio) ? ' Audio shifts by root interval, up to an octave.' : ''),
    )
  }

  if (/\b(unmute|mute|solo|unsolo|silence)\b/.test(s)) {
    const field = /\b(un)?solo\b/.test(s) ? 'solo' : 'mute'
    const active = !/\b(unmute|unsolo|off|clear|disable)\b/.test(s)
    const list = global || s.includes(' all') ? p.tracks : [t]
    for (const track of list) track[field] = active
    return done(
      (field === 'solo' ? 'Solo' : 'Mute') +
        (active ? ' on for ' : ' off for ') +
        (list.length > 1 ? 'all tracks' : t.name) +
        '.',
    )
  }
  if (
    /\b(volume|master|louder|quieter|softer|soften|quieten|level|turn .* (up|down)|turn (up|down))\b|\d\s*db/.test(
      s,
    )
  ) {
    const master = /\b(master|project|song|everything|mix)\b/.test(s)
    const level = master ? p.master : t.volume
    const relative =
      /\b(by|louder|quieter|increase|decrease|up|down|raise|lower|reduce)\b|[+-]\d/.test(s) &&
      !s.includes(' to ')
    const next = clamp(
      /\d\s*db/.test(s)
        ? (relative ? level : 1) * 10 ** (((number || 0) * direction) / 20)
        : number === undefined || relative
          ? level + direction * amount01(0.12)
          : amount01(level),
      0,
      1,
    )
    if (master) p.master = next
    else t.volume = next
    return done('Set ' + (master ? 'master' : t.name) + ' volume to ' + Math.round(next * 100) + '%.')
  }
  if (/\b(pan|panning|left|right|center|centre)\b/.test(s)) {
    t.pan = /\b(cent(er|re)|middle)\b/.test(s)
      ? 0
      : clamp(amount01(0.45) * (s.includes('left') ? -1 : 1), -1, 1)
    return done(
      'Panned ' +
        t.name +
        (t.pan === 0
          ? ' to the center.'
          : ' ' + Math.round(Math.abs(t.pan) * 100) + '% ' + (t.pan < 0 ? 'left.' : 'right.')),
    )
  }
  const fx = [
    ['reverb', /\b(reverb|verb|space|room)\b/],
    ['delay', /\b(delay|echo|echoes)\b/],
    ['drive', /\b(drive|distortion|overdrive|saturation|grit)\b/],
  ] as const
  const changed: string[] = []
  for (const [field, re] of fx)
    if (re.test(s)) {
      const remove = /\b(remove|off|disable|dry|no)\b/.test(s)
      t[field] = remove ? 0 : clamp(number === undefined ? t[field] + direction * 0.18 : amount01(0), 0, 1)
      changed.push(field + ' to ' + Math.round(t[field] * 100) + '%')
    }
  if (changed.length) return done('Set ' + changed.join(' and ') + ' on ' + t.name + '.')
  if (
    /\b(dream(y|ier)|lush|spacious|ambient|airy|ethereal|wider)\b/.test(s) &&
    !/\b(chords?|melody|beat|pads?|riff)\b/.test(s)
  ) {
    Object.assign(t, { reverb: 0.48, delay: 0.27, release: 1.6, cutoff: 6400 })
    return done('Gave ' + t.name + ' a softer top end, long reverb and a trailing echo.')
  }
  if (
    /\b(punch(y|ier)?|harder|powerful|heavy|heavier|aggressive|crunch(y|ier)|hit hard)\b/.test(s) &&
    !/\b(add|create|generate)\b.*\b(beat|drums|bassline)\b/.test(s)
  ) {
    Object.assign(t, { drive: 0.32, attack: 0.003, cutoff: 14800, reverb: 0.07 })
    return done('Added drive and reduced reverb on ' + t.name + ' for a more direct sound.')
  }
  if (/\b(bright(er)?|dark(er)?|warm(er)?|mellow|filter|cutoff)\b/.test(s)) {
    t.cutoff = clamp(number ?? (s.includes('bright') ? 17500 : s.includes('dark') ? 1400 : 3400), 80, 20000)
    return done('Set the low-pass filter on ' + t.name + ' to ' + t.cutoff + ' Hz.')
  }
  if (/\b(reverse|backward|backwards)\b/.test(s)) {
    if (!clips.length) return noClip()
    if (!clips.some((clip) => clip.audio || visibleMidi(clip))) return noMidi()
    // A reversed overhang would begin before beat zero. MIDI notes cannot
    // store negative starts; do not expose or discard a hidden tail instead.
    for (const clip of clips) {
      if (
        !clip.audio &&
        clip.notes.some((n) => n.start < passLength(clip) && n.start + n.duration > passLength(clip) + 1e-8)
      )
        return reply(
          'A note extends past the clip end. Extend the clip or shorten the note before reversing.',
        )
    }
    for (const clip of clips) {
      if (clip.audio) clip.reverse = !clip.reverse
      else {
        for (const n of clip.notes) {
          if (n.start < passLength(clip)) n.start = Math.max(0, passLength(clip) - n.start - n.duration)
        }
      }
    }
    return done('Reversed ' + label + '.')
  }
  if (/\bfade\b/.test(s)) {
    if (!clips.length) return noClip()
    const field = /\bin\b/.test(s) && !/\bout\b/.test(s) ? 'fadeIn' : 'fadeOut'
    const count = number ?? 1
    const fadeWidth = (first: number, end: number) =>
      !/\bbars?\b/.test(s)
        ? count
        : field === 'fadeIn'
          ? grid.beatAt(grid.barsAt(first) + count) - first
          : end - grid.beatAt(grid.barsAt(end) - count)
    // Audio clips have native fades. Use the editable automation lane for MIDI.
    if (clips.some((clip) => !clip.audio)) {
      const first = Math.min(...clips.map((clip) => clip.start))
      const end = Math.max(...clips.map((clip) => clip.start + clip.duration))
      const fadeIn = field === 'fadeIn'
      const width = clamp(fadeWidth(first, end), 0, end - first)
      if (!width || end > 32768) return reply('Choose a positive fade length inside the arrangement.')
      const a = fadeIn ? first : end - width
      const b = fadeIn ? first + width : end
      const preserved = (t.automation || []).filter((pt) => pt.beat < a - 0.01 || pt.beat > b + 0.01)
      if (preserved.length > 16381) return reply('There are too many volume automation points for this fade.')
      preserved.push({ beat: a, value: fadeIn ? 0 : 1 }, { beat: b, value: fadeIn ? 1 : 0 })
      if (fadeIn && a > 0) preserved.push({ beat: Math.max(0, a - 0.01), value: 1 })
      if (!fadeIn && b < 32768) preserved.push({ beat: Math.min(32768, b + 0.01), value: 1 })
      t.automation = preserved.sort((x, y) => x.beat - y.beat)
      return done('Added a volume automation fade ' + (fadeIn ? 'in' : 'out') + ' on ' + t.name + '.')
    }
    for (const clip of clips)
      clip[field] = clamp(fadeWidth(clip.start, clip.start + clip.duration), 0, clip.duration)
    return done('Set a fade ' + (field === 'fadeIn' ? 'in' : 'out') + ' on ' + label + '.')
  }

  if (/\b(repeat|double|copy|duplicate|clone|loop)\b/.test(s) && !/\b(add|generate|create|write)\b/.test(s)) {
    if (!clips.length) return noClip()
    const first = Math.min(...clips.map((clip) => clip.start))
    const span = Math.max(...clips.map((clip) => clip.start + clip.duration)) - first
    const copies = clamp(
      Number(s.match(/(\d+)\s*(times|x|copies)/)?.[1]) || (s.includes('twice') ? 2 : 1),
      1,
      16,
    )
    const layer =
      /\b(new|another|separate|different|second) track\b/.test(s) || (!c && /\btrack\b/.test(s) && !bar)
    if (layer && p.tracks.length >= 128) return reply('Track limit reached.')
    const dest = layer ? { ...t, id: uid(), name: t.name.slice(0, 250) + ' copy', clips: [] as Clip[] } : t
    if (dest.clips.length + copies * clips.length > 2048) return reply('Too many copies for one track.')
    const noteCount = (items: Clip[]) => items.reduce((sum, clip) => sum + clip.notes.length, 0)
    if (p.tracks.reduce((sum, track) => sum + noteCount(track.clips), 0) + copies * noteCount(clips) > 250000)
      return reply('Those copies would exceed the project note limit.')
    const additions: Clip[] = []
    for (let i = 0; i < copies; i++)
      for (const clip of clips)
        additions.push({
          ...cloneClip(clip),
          start: clip.start + (bar ? start - first : layer ? 0 : span) + span * i,
        })
    if (additions.some((clip) => clip.start > 32768))
      return reply('Those copies would extend past the end of the timeline.')
    if (layer) p.tracks.push(dest)
    dest.clips.push(...additions)
    return done(
      'Copied ' +
        label +
        (layer ? ' onto a new track.' : ' to bar ' + round(1 + grid.barsAt(additions[0].start)) + '.'),
      selectionOf(dest, additions[0]),
    )
  }
  if (/\b(harmoni[sz]e|harmon(y|ies)|thirds?|fifths?)\b/.test(s)) {
    if (p.tracks.length >= 128) return reply('Track limit reached.')
    if (trackRole(t) === 'drums' || !clips.some((clip) => clip.notes.length)) return noMidi()
    const k = keyOf(p.key)
    const steps = direction * (/\b(fifths?|5th)\b/.test(s) ? 4 : 2)
    const layer = {
      ...t,
      id: uid(),
      name: t.name.slice(0, 248) + ' Harmony',
      volume: t.volume * 0.7,
      pan: 0.3,
      clips: clips.map(cloneClip),
    }
    for (const clip of layer.clips)
      Object.assign(
        clip,
        mapPitches(clip, (pitch) => clamp(shiftDegree(pitch, k, steps), 0, 127)),
      )
    p.tracks.push(layer)
    return done(
      'Layered ' +
        label +
        ' with ' +
        (steps < 0 ? 'lower' : 'higher') +
        (Math.abs(steps) === 4 ? ' fifths' : ' thirds') +
        ' in ' +
        p.key +
        '.',
      selectionOf(layer, c ? layer.clips[0] : undefined),
    )
  }
  if (
    /\b(humani[sz]e|natural|organic|looser|swing|groove|quantiz\w*|quantis\w*|tighter|tighten|snap)\b/.test(
      s,
    ) &&
    !/\b(add|create|generate|write)\b.*\b(beat|melody|drums?|riff|chords?)\b/.test(s)
  ) {
    if (!clips.some(visibleMidi)) return noMidi()
    const grid = 4 / Number(s.match(/1\/(32|16|8|4)\b/)?.[1] || 16)
    const human = /human|natural|organic|looser/.test(s)
    const swing = /swing|groove/.test(s)
    for (const clip of clips)
      for (const n of clip.notes) {
        if (n.start >= passLength(clip)) continue
        if (human) {
          const at = n.start + (Math.random() - 0.5) * 0.05
          if (at < passLength(clip)) n.start = Math.max(0, at)
          n.velocity = clamp(n.velocity + (Math.random() - 0.5) * 0.14, 0.06, 1)
        } else {
          const at = quantizedStart(n.start, passLength(clip), grid)
          const offbeat = swing && Math.round(at / grid) % 2 === 1
          n.start = offbeat && at + grid * 0.28 < passLength(clip) ? at + grid * 0.28 : at
        }
      }
    return done(
      human
        ? 'Varied note timing and velocity on ' + label + '.'
        : (swing ? 'Added swing to ' : 'Quantized ') + label + ' on a 1/' + 4 / grid + ' grid.',
    )
  }

  const intent = inferIntent(s)
  if (intent && intent !== s) return edit(intent, p, selectionOf(t, c), beat)
  if (
    !compose &&
    !/\b(this|it|selected|transpose|copy|duplicate|replace|erase|delete|remove|stop|cancel|no|not|play)\b/.test(
      s,
    ) &&
    (genre || ((music || instrument) && s.split(' ').length <= 3))
  )
    return edit('add ' + s, p, selection, beat)
  return undefined
}

// Let one destination apply to an entire list, e.g. “add a compressor,
// chorus and delay to the vocals”. Keep parameter lists on one insert.
function effectList(text: string): string[] {
  const list = text.match(/^(?:please )?(add|insert|put|apply)\s+(.+?)( (?:on|for|to) .+)?$/)
  if (!list) return [text]
  const parts = list[2].split(/\s*(?:,\s*(?:and )?| and )\s*/)
  const adding = /^(?:please )?add\b/.test(text)
  const allParts =
    adding && !list[3] && parts.length > 1 && parts.every((x) => x.split(' ').length <= 3 && role(x))
  if (allParts) return parts.map((part) => 'add ' + part)
  const allEffects =
    parts.length > 1 &&
    parts.every((item) => {
      const value = wordsOf(item)
      return (
        fxNames.some((option) => hasWords(value, option.name)) || /\b(delay|drive|reverb|echo)\b/.test(value)
      )
    })
  return allEffects ? parts.map((part) => list[1] + ' ' + part + (list[3] || '')) : [text]
}

const toKeyIn = (s: string) => /\b(?:to|in|into) [a-g][#b]?\b/.test(s)
function commands(
  prompts: string[],
  project: Project,
  selection: Selection,
  beat: number,
): AssistantReply | undefined {
  const parts = prompts
    .flatMap(splitCommands)
    .flatMap((raw) =>
      effectList(normalize(raw)).map((text) => ({ text, raw: raw.trim().replace(/[.!?]+$/, '') })),
    )
  if (parts.length > 8) return { message: 'Try up to eight changes at once.' }
  if (!parts.length) return undefined
  // Check the complete request, before applying even its first command.
  const layer = octaveRequest(prompts.join('; '))
  if (layer) return { message: typeof layer === 'string' ? layer : selectNotes }
  // Reuse audio and peak buffers, which edits never mutate.
  let p: Project = {
    ...project,
    tracks: project.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => ({ ...c, notes: c.notes.map((n) => ({ ...n })) })),
    })),
  }
  const messages: string[] = []
  let current = selection
  for (const part of parts) {
    if (/\b(don't|dont|do not|never)\b/.test(part.text)) return
    if (/\bwithout\b/.test(part.text) && !/\b(?:band|players)\b/.test(part.text)) return
    const rekey = part.text.match(
      /^(?:please )?(?:change|switch|put|set|make) (?:this|it|the song|everything)(?: song)? (?:to|in|into) ([a-g][#b]?(?: (?:sharp|flat))? (?:minor|major))$/,
    )
    if (rekey) part.text = 'change the key to ' + rekey[1]
    const mood = part.text.match(
      /\b(sadder|darker|melancholy|moodier|minor|happier|cheerful|cheerier|major)\b/,
    )
    if (
      mood &&
      /^(?:please )?(?:make|turn|change)\b.*\b(?:it|this|song|everything|sound|feel|key)\b/.test(part.text) &&
      !toKeyIn(part.text)
    ) {
      const minor = !/happier|cheer|major/.test(mood[1])
      const now = keyOf(p.key)
      // “Darker” can also be about tone, which is all that is left once a song is minor.
      if (now.minor !== minor)
        part.text =
          'change the key to ' + now.name.split(' ')[0].toLowerCase() + (minor ? ' minor' : ' major')
      else if (mood[1] !== 'darker')
        return { message: 'This song is already in ' + now.name + '. Try a slower or faster tempo.' }
    }
    // “Change the piano to strings” names two sounds. The first is the track.
    const swap = part.text.match(
      /^(?:please )?(?:change|switch|turn|swap|replace) (?:the |my )?(.+?) (?:to|into|for|with) (.+)$/,
    )
    if (
      swap &&
      !/\b(?:kit|key|tempo|volume|bpm|level|pan|style|name|chords?)\b/.test(part.text) &&
      !/^(?:this|it)\b/.test(swap[1])
    ) {
      const from = pointedAt(swap[1], p, { trackId: '' })
      if (from.length === 1 && from[0].instrument !== 'audio') {
        current = { trackId: from[0].id }
        part.text = 'switch to ' + swap[2].replace(/^(?:a |an |some )/, '')
      }
    }
    const result: AssistantReply | undefined =
      musicRequest(part.raw, part.text, p, current, beat) ??
      harmonyCommand(part.raw, p, current, beat) ??
      edit(part.text, p, current, beat)
    if (!result) return undefined
    if (!result.project) return result
    p = result.project
    messages.push(result.message)
    current = result.selection || current
  }
  return { message: messages.join(' '), project: p, selection: current }
}

export function localCommand(prompt: string, project: Project, selection: Selection, beat: number) {
  if (prompt.length > 1200) return { message: 'Keep requests under 1,200 characters.' }
  const attempt = (text: string) => commands([text], project, selection, beat)
  const first = attempt(prompt)
  if (first) return first
  // Then without the politeness, and last with small slips corrected.
  const asked = plainly(prompt)
  const simple = wanted(asked.toLowerCase() === asked ? asked : asked[0].toLowerCase() + asked.slice(1))
  const second = simple !== prompt ? attempt(simple) : undefined
  if (second) return second
  const spelled = respell(simple, [...vocabulary, ...project.tracks.map((t) => t.name.toLowerCase())])
  return spelled !== simple ? attempt(spelled) : undefined
}
// Words worth correcting when a request with them made no sense as typed.
const vocabulary = [
  ...fxTypes.map((type) => fxCatalog[type].name.toLowerCase()).filter((name) => !name.includes(' ')),
  ...'transpose semitone semitones octave octaves quantize humanize harmonize harmony melody chords chord progression arpeggio bassline guitar piano drums drummer drumbeat vocals vocal reverb delay chorus compressor limiter distortion volume louder quieter faster slower tempo duplicate reverse normalize automation track tracks folder freeze unfreeze rename delete remove busier simpler swing energy band player players session guitarist bassist keyboardist octave minor major hyperpop acoustic electronic trap house disco reggae master equalizer brighter warmer dreamier wider'.split(
    ' ',
  ),
]

export async function ask(
  prompt: string,
  project: Project,
  selection: Selection,
  beat: number,
): Promise<AssistantReply> {
  const local = forceModel.test(prompt) ? undefined : localCommand(prompt, project, selection, beat)
  if (local) return { ...local, source: 'Local' }
  const fallback = { message: 'I couldn’t match that request. ' + guide, source: 'Local', unmatched: true }
  if (demo || typeof window === 'undefined') return fallback
  // Discover whether the host opted in before sending any contents to the server.
  try {
    const status = await fetch('/api/assistant', { signal: AbortSignal.timeout(2500), cache: 'no-store' })
    if (!status.ok || !(await status.json()).enabled) {
      return forceModel.test(prompt)
        ? { message: 'The host hasn’t enabled an Ollama model. ' + guide, source: 'Local' }
        : fallback
    }
    const t = project.tracks.find((track) => track.id === selection.trackId)
    const context = {
      bpm: project.bpm,
      key: project.key,
      beats: project.beats,
      beatUnit: project.beatUnit || 4,
      position: meter(project).position(beat),
      currentTempo: timing(project).tempo(beat),
      selectedTrack: t ? project.tracks.indexOf(t) + 1 : null,
      summary: t ? describe(project, t, selectClip(t, selection)) : null,
      tracks: project.tracks
        .slice(0, 64)
        .map((track, i) => [i + 1, track.name.slice(0, 40), track.instrument]),
    }
    const response = await fetch('/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: prompt.replace(forceModel, '').slice(0, 1200), context }),
      signal: AbortSignal.timeout(31000),
    })
    if (!response.ok) return { message: 'Ollama is unavailable. ' + guide, source: 'Local' }
    const data = await response.json()
    if (Array.isArray(data.commands) && data.commands.length) {
      const result = commands(data.commands, project, selection, beat)
      return result ? { ...result, source: 'Ollama' } : fallback
    }
    return data.answer ? { message: String(data.answer), source: 'Ollama' } : fallback
  } catch {
    return fallback
  }
}
