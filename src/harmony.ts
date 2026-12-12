import { makeTrack } from './music'
import { type Project, type Selection, type Instrument } from './model'
import {
  type Chord,
  type Style,
  type Symbol,
  playChords,
  conform,
  degree,
  progression,
  songChords,
  recognizeClip,
  chordName,
  replaceChords,
} from './chords'
import { meter } from './conductor'

export const partTimbres: Record<Style, Instrument> = {
  Keys: 'piano',
  Strum: 'guitar',
  Picked: 'guitar',
  Bass: 'bass',
  Pulses: 'pluck',
  Arpeggio: 'lead',
  Strings: 'pad',
}
export function addPart(
  p: Project,
  chords: Chord[],
  style: Style,
  options?: Parameters<typeof playChords>[2],
) {
  const track = makeTrack(partTimbres[style], p.tracks.length)
  const clip = playChords(chords, style, options)
  track.clips = [clip]
  track.name = clip.name
  return track
}
export function suggested(key: string, which: string): Symbol[] {
  const minor = /min|^[a-g][#b]?m$/i.test(key)
  const choices: Record<string, number[]> = {
    Hook: minor ? [0, 5, 2, 6] : [0, 4, 5, 3],
    'Late night': minor ? [3, 6, 2, 0] : [1, 4, 0, 5],
    Lift: minor ? [5, 6, 0, 2] : [3, 4, 2, 5],
    Indie: minor ? [0, 2, 3, 5] : [0, 2, 3, 1],
    Resolve: minor ? [1, 4, 0, 0] : [1, 4, 0, 0],
    Falling: minor ? [0, 6, 5, 4] : [0, 6, 5, 4],
  }
  const extended = which === 'Late night' || which === 'Resolve'
  return (choices[which] || choices.Hook).map((d, k) => {
    const c = degree(key, d, extended)
    if (minor && d === 4 && (which === 'Resolve' || which === 'Falling'))
      return { ...c, quality: '7' as const }
    if (which === 'Late night' && k === 3) return { ...c, quality: 'm9' as const }
    if (which === 'Resolve' && k === 3) return { ...c, quality: minor ? ('m9' as const) : ('maj9' as const) }
    return c
  })
}
export function asChordText(key: string, which: string) {
  return suggested(key, which)
    .map((c) => chordName(c, key))
    .join('  ')
}
export function writeHarmony(
  p: Project,
  selection: Selection,
  chords: Chord[],
  style: Style,
  options?: Parameters<typeof playChords>[2],
) {
  if (p.tracks.length >= 128) throw Error('Choose a project with fewer than 128 tracks.')
  const t = addPart(p, chords, style, options)
  return {
    project: { ...p, chords, tracks: [...p.tracks, t] },
    selection: { trackId: t.id, clipId: t.clips[0].id },
  }
}
export function harmonyCommand(s: string, p: Project, selection: Selection, playhead: number) {
  const t = p.tracks.find((t) => t.id === selection.trackId)
  const c = t?.clips.find((i) => i.id === selection.clipId)
  const pitched = c && t?.instrument !== 'drums' && !c.audio
  const key = p.key
  const list = songChords(p)
  const absolute = s.match(/\b(?:bar|measure)\s+(\d+)/i)
  const grid = meter(p)
  const start = absolute ? grid.start(Math.max(0, Number(absolute[1]) - 1)) : grid.floor(playhead)
  const title = (chords: Chord[]) =>
    chords
      .slice(0, 12)
      .map((q) => chordName(q, key))
      .join(' · ') + (chords.length > 12 ? ' …' : '')
  const say = (message: string) => ({ message })
  try {
    const match = s.match(
      /\b(?:put|add|use|set|write|make|change)\s+(?:the |my )?(?:chord progression|chord track|chords?|progression)(?:\s+(?:to|as|is|of)|\s*:)?\s+(.+?)(?:\s+(?:starting )?(?:at|from|on|in)\s+(?:bar|measure)\s+\d+)?$/i,
    )
    if (
      match &&
      match[1] &&
      !/^(?:at|from|in|to|over|an|for|on|the|with|progression|track)\b/i.test(match[1])
    ) {
      const words = match[1].trim()
      if (!/^[a-giv#♯♭]/i.test(words)) return
      const rows = progression(words, p, start)
      return {
        message: 'Set ' + title(rows) + ' on the chord track at bar ' + (grid.bar(start) + 1) + '.',
        project: { ...p, chords: replaceChords(list, rows) },
        selection,
      }
    }
    if (/\b(recogni[sz]e|detect|extract|find|identify)\b.*\bchords?\b/i.test(s)) {
      if (!pitched) return say('Select a pitched MIDI clip to read its chords.')
      const found = recognizeClip(c, p, /\bhalf\b/i.test(s) ? 0.5 : 1)
      return {
        message: 'Detected ' + title(found) + ' in ' + c.name + '.',
        project: { ...p, chords: replaceChords(list, found, c.start, c.start + c.duration) },
        selection,
      }
    }
    if (/\b(?:what|list|show|name)\b.*\b(?:chord track|progression|chords)\b/i.test(s))
      return say(list.length ? title(list) + '.' : 'Use “set chords to Am F C G” to start a chord track.')
    if (/\b(fit|conform|snap|follow|match)\b.*\b(chords?|progression|harmony)\b/i.test(s)) {
      if (!pitched) return say('Choose a MIDI clip with a melody or bassline.')
      const next = conform(c, list, t!.instrument === 'bass')
      return {
        message: 'Fit the pitches in ' + c.name + ' to the chord track and kept their timing.',
        project: {
          ...p,
          tracks: p.tracks.map((q) =>
            q === t ? { ...t, clips: t.clips.map((m) => (m === c ? next : m)) } : q,
          ),
        },
        selection,
      }
    }
    if (
      /\b(write|add|create|play|make|build|generate|arrange)\b.*\b(from|over|using|with|along|following|to)\b.*\b(chords|chord track|progression)\b/i.test(
        s,
      )
    ) {
      const style: Style = /\bbass(line)?\b/i.test(s)
        ? 'Bass'
        : /\b(arp|arpeggio)\b/i.test(s)
          ? 'Arpeggio'
          : /\b(pad|strings?)\b/i.test(s)
            ? 'Strings'
            : /pick/i.test(s)
              ? 'Picked'
              : /\b(strum|guitar)\b/i.test(s)
                ? 'Strum'
                : /\b(pulses?|plucks?)\b/i.test(s)
                  ? 'Pulses'
                  : 'Keys'
      return {
        message: 'Wrote ' + style.toLowerCase() + ' from ' + title(list) + ' on a new MIDI track.',
        ...writeHarmony(p, selection, list, style),
      }
    }
    if (/\bclear (the |my )?chord track\b/i.test(s))
      return {
        message: 'Cleared the chord track and kept all recorded notes.',
        project: { ...p, chords: undefined },
        selection,
      }
  } catch (e) {
    return say((e as Error).message)
  }
}
