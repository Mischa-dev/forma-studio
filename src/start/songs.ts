import { blank, demo, makePattern, makeTrack } from '../music'
import { startSong, starters } from '../templates'
import { addPlayers, type Request } from '../players/band'
import { bands } from '../players/styles'
import { bundledKit } from '../percussion'
import { makeFxPreset } from '../fx'
import type { Project, Track } from '../model'

export type SongTemplate = { id: string; name: string; info: string; make: () => Project }

function band(name: string, length: Request['length'], without: string[] = []) {
  const chosen = bands.find((b) => b.name === name)!
  const play = Object.fromEntries(Object.entries(chosen.play).filter(([role]) => !without.includes(role)))
  return addPlayers(
    { ...blank(), bpm: chosen.bpm },
    { play, length, chords: chosen.chords, bpm: chosen.bpm, start: 0 },
  ).project
}
const voice = (p: Project, name: string): Track => ({
  ...makeTrack('audio', p.tracks.length),
  name,
  reverb: 0.14,
  fx: makeFxPreset('vocal'),
})

function writeSong(): Project {
  const p = band('Singer-songwriter', 'full')
  return { ...p, master: 1, name: 'My song', tracks: [...p.tracks, voice(p, 'Vocal')] }
}
/** The voice comes first, so it is the track that is ready to record. */
function sing(): Project {
  const p = band('Ballad', 16, ['guitar', 'bass'])
  const lead = voice(p, 'Lead vocal'),
    harmony = { ...voice(p, 'Harmony'), volume: 0.5, pan: 0.2 }
  return {
    ...p,
    name: 'Vocal sketch',
    master: 1,
    // The drums sit back, so the piano can be as loud as in the other songs.
    tracks: [lead, harmony, ...p.tracks.map((t) => (t.instrument === 'drums' ? { ...t, volume: t.volume * 0.6 } : { ...t, volume: Math.min(1, t.volume * 1.5) }))].map((t, i) => ({ ...t, color: makeTrack('audio', i).color })),
  }
}
function beat(): Project {
  const p: Project = { ...blank(), name: 'New beat', master: 0.68, bpm: 142, key: 'F minor', loopEnd: 16 }
  const drums: Track = { ...makeTrack('drums', 0), name: 'Drums', ...bundledKit('Studio 808') }
  const bass: Track = { ...makeTrack('bass', 1), name: '808' }
  const keys: Track = { ...makeTrack('piano', 2), name: 'Chords', volume: 0.52 }
  const lead: Track = { ...makeTrack('pluck', 3), name: 'Melody' }
  drums.clips = [{ ...makePattern(drums, p, 0, 4, 'trap'), name: 'Beat' }]
  bass.clips = [{ ...makePattern(bass, p, 0, 4, 'trap'), name: 'Low end' }]
  keys.clips = [{ ...makePattern(keys, p, 0, 4, 'soft chords'), name: 'Chords' }]
  return { ...p, tracks: [drums, bass, keys, lead] }
}

export const songTemplates: SongTemplate[] = [
  { id: 'write', name: 'Write a song', info: 'A band follows your chords, section by section', make: writeSong },
  { id: 'beat', name: 'Make a beat', info: 'Drums, 808 and chords, with room for a melody', make: beat },
  { id: 'sing', name: 'Sing something', info: 'Vocal tracks over soft piano and drums', make: sing },
]
const arrangement = (pack: string): SongTemplate => {
  const s = starters.find((s) => s.pack === pack)!
  return { id: 'style:' + pack, name: s.tags[0], info: pack + ' · ' + s.bpm + ' BPM', make: () => startSong(pack) }
}
const first = [
  'Day Trip',
  'Front Porch',
  'Study Hall',
  'Candy Circuit',
  'Mirror Ball',
  'Little Theatre',
  'Arcade Sunset',
  'Cloud Atlas',
]
/** Whole arrangements to take apart. The first eight cover very different ground. */
export const styleTemplates: SongTemplate[] = [
  ...first,
  ...starters.map((s) => s.pack).filter((p) => !first.includes(p)),
].map(arrangement)
export const shownStyles = first.length
export const exampleSong = demo
