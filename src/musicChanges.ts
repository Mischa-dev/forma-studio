import { chordName } from './chords'
import { meter } from './conductor'
import { fxCatalog } from './fx'
import { folderView } from './folders'
import { catalog } from './instruments'
import { styleOf } from './players/styles'
import type { Clip, Project, Track } from './model'

/** Equal values, with shared references settled at once so audio data is never walked. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const x = a as Record<string, unknown>,
    y = b as Record<string, unknown>
  for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) if (!same(x[key], y[key])) return false
  return true
}
const percent = (n: number) => Math.round(n * 100) + '%'
const count = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's')
const soundOf = (t: Track) =>
  t.plugin
    ? 'a plugin'
    : t.monk
      ? 'MonkSynth ' + t.monk.name
      : t.kitName || (t.program !== undefined ? catalog[t.program]?.name : undefined) || t.instrument
const values: [keyof Track, string][] = [
  ['volume', 'volume'],
  ['reverb', 'reverb'],
  ['delay', 'delay'],
  ['drive', 'drive'],
]

function clipChanges(old: Clip, now: Clip): string[] {
  const list: string[] = []
  if (old.player && now.player && old.player.style !== now.player.style)
    list.push('now plays ' + styleOf(now.player).name)
  else if (!same(old.player, now.player)) list.push('played differently')
  else if (!same(old.notes, now.notes)) {
    const added = now.notes.length - old.notes.length
    list.push(added ? count(Math.abs(added), 'note') + (added > 0 ? ' added' : ' removed') : 'notes changed')
  }
  if (!same(old.start, now.start)) list.push('moved')
  if (!same(old.loop, now.loop)) list.push(now.loop ? 'looped' : 'no longer looped')
  else if (!same(old.duration, now.duration)) list.push(now.duration > old.duration ? 'longer' : 'shorter')
  const rest = (c: Clip) => ({ ...c, player: 0, notes: 0, head: 0, start: 0, loop: 0, duration: 0, name: 0 })
  if (!list.length && !same(rest(old), rest(now))) list.push('adjusted')
  return list
}
function trackChanges(old: Track, now: Track): string[] {
  const list: string[] = []
  if (old.name !== now.name) list.push('renamed to ' + now.name)
  const sound = soundOf(now)
  if (sound !== soundOf(old)) list.push('sound is now ' + sound)
  for (const [key, name] of values)
    if (old[key] !== now[key])
      list.push(name + ' ' + percent(Number(old[key])) + ' to ' + percent(Number(now[key])))
  if (old.pan !== now.pan)
    list.push('moved ' + (now.pan ? (now.pan < old.pan ? 'left' : 'right') : 'to the center'))
  if (old.mute !== now.mute) list.push(now.mute ? 'muted' : 'unmuted')
  if (old.solo !== now.solo) list.push(now.solo ? 'soloed' : 'no longer soloed')
  if (!!old.frozen !== !!now.frozen) list.push(now.frozen ? 'frozen' : 'unfrozen')
  const had = new Map((old.fx || []).map((f) => [f.id, f])),
    has = new Set((now.fx || []).map((f) => f.id))
  for (const f of now.fx || []) {
    const was = had.get(f.id)
    if (!was) list.push(fxCatalog[f.type].name + ' added')
    else if (!same(was, f)) list.push(fxCatalog[f.type].name + ' adjusted')
  }
  for (const f of old.fx || []) if (!has.has(f.id)) list.push(fxCatalog[f.type].name + ' removed')
  if (
    !same(
      [old.eq, old.eqOff, old.eqLow, old.eqMid, old.eqHigh, old.eqFreq],
      [now.eq, now.eqOff, now.eqLow, now.eqMid, now.eqHigh, now.eqFreq],
    )
  )
    list.push('EQ changed')
  if (!same([old.automation, old.curves], [now.automation, now.curves])) list.push('automation changed')
  if (!same([old.output, old.sends, old.duck], [now.output, now.sends, now.duck]))
    list.push('routing changed')

  const clips = new Map(old.clips.map((c) => [c.id, c]))
  const added = now.clips.filter((c) => !clips.has(c.id))
  const gone = old.clips.filter((c) => !now.clips.some((x) => x.id === c.id))
  if (added.length)
    list.push(added.length === 1 ? added[0].name + ' added' : count(added.length, 'region') + ' added')
  if (gone.length)
    list.push(gone.length === 1 ? gone[0].name + ' removed' : count(gone.length, 'region') + ' removed')
  const edited = now.clips.flatMap((c) => {
    const was = clips.get(c.id)
    const changes = was && was !== c ? clipChanges(was, c) : []
    return changes.length ? [changes] : []
  })
  if (edited.length === 1) list.push(...edited[0])
  else if (edited.length) {
    const alike = edited.every((e) => e.join() === edited[0].join())
    list.push(alike ? edited[0].join(', ') : count(edited.length, 'region') + ' changed')
  }
  const known = [
    'id',
    'name',
    'clips',
    'volume',
    'pan',
    'mute',
    'solo',
    'frozen',
    'fx',
    'folder',
    'reverb',
    'delay',
    'drive',
  ]
  if (!list.length) {
    const rest = (t: Track) => Object.fromEntries(Object.entries(t).filter(([k]) => !known.includes(k)))
    if (!same(rest(old), rest(now))) list.push('sound adjusted')
  }
  return list
}

/** What is different between two versions of a song, in words, most important first. */
export function musicChanges(before: Project, after: Project): string[] {
  const list: string[] = []
  if (before.bpm !== after.bpm) list.push('Tempo ' + before.bpm + ' to ' + after.bpm + ' BPM')
  if (!same(before.tempos, after.tempos)) list.push('Tempo changes edited')
  if (before.key !== after.key) list.push('Key ' + before.key + ' to ' + after.key)
  if (!same([before.beats, before.beatUnit, before.meters], [after.beats, after.beatUnit, after.meters]))
    list.push('Time signature ' + after.beats + '/' + (after.beatUnit || 4))
  if (before.master !== after.master)
    list.push('Main volume ' + percent(before.master) + ' to ' + percent(after.master))
  if (
    !same(
      [before.fx, before.eq, before.eqOff, before.masterMode],
      [after.fx, after.eq, after.eqOff, after.masterMode],
    )
  )
    list.push('Mastering changed')
  const old = new Map(before.tracks.map((t) => [t.id, t]))
  const kept = new Set(after.tracks.map((t) => t.id))
  const grid = meter(after)
  for (const t of after.tracks) {
    const was = old.get(t.id)
    if (!was) {
      const from = Math.min(...t.clips.map((c) => c.start)),
        to = Math.max(...t.clips.map((c) => c.start + c.duration))
      const bars = t.clips.length
        ? ' · bars ' +
          (grid.bar(from + 1e-6) + 1) +
          ' to ' +
          Math.max(grid.bar(from + 1e-6) + 1, Math.ceil(grid.barsAt(to) - 1e-6))
        : ''
      list.push('New track ' + t.name + ' (' + soundOf(t) + ')' + bars)
    } else if (was !== t) {
      const changes = trackChanges(was, t)
      if (changes.length) list.push(was.name + ': ' + changes.join(', '))
    }
  }
  for (const t of before.tracks) if (!kept.has(t.id)) list.push('Track ' + t.name + ' removed')
  const folders = new Map((before.folders || []).map((f) => [f.id, f]))
  for (const f of after.folders || []) {
    const inside = after.tracks.filter((t) => t.folder === f.id).map((t) => t.name)
    if (!folders.has(f.id)) list.push('New folder ' + folderView(after, f).name + ': ' + inside.join(', '))
  }
  for (const f of before.folders || [])
    if (!after.folders?.some((x) => x.id === f.id))
      list.push('Folder ' + folderView(before, f).name + ' unpacked')
  if (!same(before.chords, after.chords)) {
    const chords = (after.chords || []).slice(0, 4).map((c) => chordName(c, after.key))
    list.push(
      chords.length
        ? 'Chord track: ' + chords.join(', ') + ((after.chords || []).length > 4 ? '…' : '')
        : 'Chord track cleared',
    )
  }
  if (!same(before.markers, after.markers)) {
    const names = (after.markers || []).map((m) => m.name)
    list.push(
      names.length
        ? 'Sections: ' + names.slice(0, 8).join(', ') + (names.length > 8 ? '…' : '')
        : 'Sections cleared',
    )
  }
  if (!same(before.buses, after.buses) && !list.length) list.push('Mixer buses changed')
  return list
}
