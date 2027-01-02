import { bundledKit } from './percussion'
import { loops, loopTrack } from './packs'
import { makeFx, makeFxPreset } from './fx'
import { blank, makeTrack } from './music'
import { uid, type Project, type Track, type Clip } from './model'
import { sliceClip } from './utils'

export const starters = loops.filter((_, index) => index % 12 === 0)
/** Master volumes that bring every starter to about the same loudness, -17 LUFS, measured from its export. */
export const starterMaster: Record<string, number> = {
  'Front Porch': 0.87,
  'Day Trip': 0.77,
  'Study Hall': 0.63,
  'Candy Circuit': 0.71,
  'Mirror Ball': 0.79,
  'Little Theatre': 0.6,
  'Arcade Sunset': 0.74,
  'Open Windows': 0.82,
  'Crash Override': 0.71,
  'Cloud Atlas': 0.77,
  'Monorail': 0.82,
  'Night Ferry': 0.77,
  'Solder': 0.77,
  'Solar Flare': 0.68,
  'Underpass': 0.62,
  'Cold Front': 0.68,
  'Tide Pool': 0.85,
  'Sample Counter': 0.61,
  'Velvet Rope': 0.83,
  'Late Checkout': 0.58,
  'Night Market': 0.77,
  'City Limits': 0.65,
  'Cut & Splice': 0.71,
  'Malec\u00f3n': 0.7,
  'Golden Hour': 0.85,
  'Midnight Terrace': 0.74,
  'Copacabana': 0.86,
  'Sound Yard': 0.68,
  'Barrio Brass': 0.69,
  'Summer Pool': 0.8,
  'Blue Note Club': 0.85,
  'Saturday Shoes': 0.78,
  'Pocket Change': 0.83,
  'Static Youth': 0.6,
  'River Road': 0.74,
  'Ironworks': 0.62,
  'Orange County': 0.82,
}
export function startSong(pack: string, name = ''): Project {
  const parts = loops.filter((l) => l.pack === pack)
  const source = parts[0]
  if (!source) throw new Error('Unknown starter pack')
  const genre = source.tags[0]
  const acoustic = /Acoustic|Folk|Country|Bossa|Jazz|Soul/.test(genre)
  const guitar = /Rock|Metal|Punk/.test(genre)
  const pop = genre === 'Hyperpop'
  const calm = /Ambient|Cinematic/.test(genre)
  const loFi = /Lo-fi|Hip Hop|R&B/.test(genre)
  const length = source.bars * 4
  const project = {
    ...blank(),
    name: name || pack,
    bpm: source.bpm,
    key: source.key,
    tracks: [] as Track[],
    master: starterMaster[pack] ?? 0.7,
    loopEnd: length * 3,
  }
  const phases = [0, length * 0.5, length * 1.5, length * 2.5, length * 3]
  const markers = ['Intro', 'Verse', calm ? 'Lift' : acoustic || guitar ? 'Chorus' : 'Drop', 'Outro'].map(
    (name, i) => ({
      name,
      beat: phases[i],
      id: uid(),
      color: ['#7fdcbb', '#ab94f2', '#f89173', '#74cfea'][i],
    }),
  )
  // Keep one timbre per track across alternate grooves and turnarounds.
  function line(title: string, volume: number, pan: number, sections: (number | null)[], program?: number) {
    const first = sections.find((n) => n !== null)!
    const track = loopTrack(parts[first], project, 0)
    const clips: Clip[] = []
    sections.forEach((index, i) => {
      if (index === null) return
      const start = phases[i],
        duration = phases[i + 1] - start
      const clip = loopTrack(parts[index], project, 0).clips[0]
      const trimmed = sliceClip(clip, i === 3 ? length - duration : 0, duration, project.bpm)
      clips.push({ ...trimmed, start })
    })
    const result: Track = { ...track, name: title, volume, pan, clips, program }
    if (result.instrument === 'drums')
      Object.assign(
        result,
        bundledKit(
          acoustic
            ? 'Soft Brushes'
            : guitar
              ? 'Big Studio'
              : pop
                ? 'Studio 808'
                : loFi
                  ? 'Dusty Tape'
                  : calm
                    ? 'Jazz Club'
                    : 'Big Studio',
        ),
      )
    if (program !== undefined)
      Object.assign(result, {
        sustain: 1,
        detune: 0,
        attack: 0.003,
        cutoff: 18000,
        delay: 0,
        drive: 0,
        reverb: 0.08,
        release: 0.22,
      })
    project.tracks.push(result)
    return result
  }
  if (acoustic) {
    line('Fingerstyle', 0.63, -0.2, [10, 10, null, 10], 24).fx = makeFxPreset('acoustic')
    line('Grand piano', 0.49, 0.16, [null, 3, 3, null], 0)
    line('Steel strings', 0.48, -0.24, [null, null, 4, null], 25)
    line('Upright bass', 0.69, 0, [null, 2, 8, null], 32)
    line('Rhythm', 0.34, 0, [null, 11, 1, null])
    line('Piano answer', 0.56, 0.05, [null, null, 6, 6], 0)
  } else {
    const lead = line(
      guitar ? 'Lead guitar' : 'Hook',
      pop ? 0.47 : 0.55,
      0.06,
      [null, null, 0, null],
      guitar ? 29 : undefined,
    )
    lead.fx = pop ? makeFxPreset('hyperpop') : [makeFx('pingpong', { feedback: 23 }, 0.15)]
    const keys = line(
      guitar ? 'Rhythm guitar' : 'Chords',
      0.47,
      -0.15,
      [guitar ? 4 : 3, guitar ? 4 : 3, guitar ? 4 : 3, null],
      guitar ? 30 : loFi ? 4 : undefined,
    )
    keys.fx = loFi ? makeFxPreset('tape') : [makeFx('chorus', { depth: 24 }, 0.14)]
    line('Bass', calm ? 0.45 : 0.68, 0, [null, 2, 8, null])
    const kit = line('Main kit', calm ? 0.22 : 0.76, 0, [null, 1, 7, null])
    if (pop) kit.fx = makeFxPreset('drums')
    line('Percussion', calm ? 0.16 : 0.32, 0.15, [null, 11, 11, null])
    line('Response', 0.44, 0.2, [null, 6, null, 6], loFi ? 0 : undefined).fx = [
      makeFx('plate', { decay: 1.5 }, 0.12),
    ]
    line(calm ? 'Swell' : 'Texture', calm ? 0.56 : 0.33, -0.08, [9, null, 9, 9])
    if (pop || calm) line('Arpeggio', 0.35, 0.24, [5, null, 5, null])
  }
  project.tracks.push({ ...makeTrack('audio', project.tracks.length), name: 'Vocal', reverb: 0.12 })
  return { ...project, markers }
}
