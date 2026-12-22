import type { Instrument, Track } from './model'

/** The recorded Studio Instruments. They follow the 128 General MIDI programs,
 * in the order scripts/render-studio.py builds them. Add new ones at the end:
 * songs store the number. */
export type StudioPatch = {
  name: string
  family: string
  instrument: Instrument
  gm: number // The nearest General MIDI program, for MIDI and score export
  tags: string[]
  credit: keyof typeof studioCredits
  sound?: Partial<Track>
}
export const studioCredits = {
  versilian: ['Versilian Studios', 'https://github.com/sgossner/VCSL'],
  orchestra: ['Versilian Studios', 'https://github.com/sgossner/VSCO-2-CE'],
  freepats: ['FreePats · Roberto', 'https://freepats.zenvoid.org/Guitar/acoustic-guitar.html'],
  shiny: ['Karoryfer Samples', 'https://github.com/sfzinstruments/karoryfer.shinyguitar'],
  emily: ['Karoryfer Samples', 'https://github.com/sfzinstruments/karoryfer.emilyguitar'],
  green: ['Karoryfer Samples', 'https://github.com/sfzinstruments/karoryfer.black-and-green-guitars'],
  basses: ['Karoryfer Samples', 'https://github.com/sfzinstruments/karoryfer.black-and-blue-basses'],
  meatbass: ['Karoryfer Samples', 'https://github.com/sfzinstruments/karoryfer.meatbass'],
} as const

const bowed = { attack: 0.012, release: 0.42, reverb: 0.2 }
const blown = { attack: 0.006, release: 0.2, reverb: 0.16 }
const ringing = { release: 0.6, reverb: 0.18 }
export const studioPatches: StudioPatch[] = [
  ['Studio Grand Piano', 'Piano', 'piano', 0, 'versilian', 'steinway keys', { release: 0.32 }],
  ['Studio Upright Piano', 'Piano', 'piano', 0, 'versilian', 'keys intimate vintage', { release: 0.32 }],
  ['Studio String Section', 'Ensemble', 'pad', 48, 'orchestra', 'orchestra strings legato', bowed],
  ['Studio Short Strings', 'Ensemble', 'pluck', 48, 'orchestra', 'orchestra spiccato staccato', ringing],
  ['Studio Plucked Strings', 'Strings', 'pluck', 45, 'orchestra', 'orchestra pizzicato', ringing],
  ['Studio Tremolo Strings', 'Strings', 'pad', 44, 'orchestra', 'orchestra tension film', bowed],
  ['Studio Violins', 'Strings', 'lead', 48, 'orchestra', 'orchestra strings section', bowed],
  ['Studio Violas', 'Strings', 'lead', 48, 'orchestra', 'orchestra strings section', bowed],
  ['Studio Cellos', 'Strings', 'lead', 48, 'orchestra', 'orchestra strings section', bowed],
  ['Studio Double Bass', 'Strings', 'bass', 43, 'orchestra', 'orchestra contrabass bowed', bowed],
  ['Studio Solo Violin', 'Strings', 'lead', 40, 'orchestra', 'fiddle vibrato', bowed],
  ['Studio Harp', 'Strings', 'pluck', 46, 'versilian', 'orchestra concert', { release: 1.2, reverb: 0.18 }],
  ['Studio Nylon Guitar', 'Guitar', 'guitar', 24, 'freepats', 'classical spanish acoustic', {}],
  ['Studio Acoustic Guitar', 'Guitar', 'guitar', 25, 'shiny', 'steel archtop', {}],
  ['Studio Clean Guitar', 'Guitar', 'guitar', 27, 'emily', 'electric', {}],
  ['Studio Jazz Guitar', 'Guitar', 'guitar', 26, 'green', 'electric hollow gretsch', {}],
  ['Studio Finger Bass', 'Bass', 'bass', 33, 'basses', 'electric', { release: 0.12, reverb: 0 }],
  ['Studio Picked Bass', 'Bass', 'bass', 34, 'basses', 'electric rock', { release: 0.12, reverb: 0 }],
  [
    'Studio Upright Bass',
    'Bass',
    'bass',
    32,
    'meatbass',
    'jazz double acoustic',
    { release: 0.16, reverb: 0.04 },
  ],
  ['Studio Brass Section', 'Brass', 'lead', 61, 'orchestra', 'orchestra horns', blown],
  [
    'Studio Brass Stabs',
    'Brass',
    'pluck',
    61,
    'orchestra',
    'orchestra horns staccato hits',
    { release: 0.4, reverb: 0.16 },
  ],
  ['Studio Trumpet', 'Brass', 'lead', 56, 'orchestra', 'orchestra solo', blown],
  ['Studio Trombone', 'Brass', 'lead', 57, 'orchestra', 'orchestra solo', blown],
  ['Studio French Horn', 'Brass', 'lead', 60, 'orchestra', 'orchestra solo', blown],
  ['Studio Tuba', 'Brass', 'bass', 58, 'orchestra', 'orchestra solo', blown],
].map(([name, family, instrument, gm, credit, tags, sound]) => ({
  name,
  family,
  instrument,
  gm,
  credit,
  tags: (tags as string).split(' '),
  sound,
})) as StudioPatch[]

export const firstStudio = 128
export const lastProgram = firstStudio + studioPatches.length - 1
export const studioPatch = (program?: number): StudioPatch | undefined =>
  program === undefined ? undefined : studioPatches[program - firstStudio]
/** Settings that let a recording through as it was played. */
export const naturalSound = (program: number): Partial<Track> => ({
  cutoff: 19000,
  resonance: 0.02,
  detune: 0,
  attack: 0.003,
  decay: 0.1,
  sustain: 1,
  release: 0.23,
  delay: 0,
  reverb: 0.11,
  drive: 0,
  volume: 0.74,
  ...studioPatch(program)?.sound,
})
/** A MIDI file or score can only name the 128 standard sounds. */
export const gmProgram = (program: number) => studioPatch(program)?.gm ?? program
/** The recorded version of a General MIDI sound, where there is one. */
export function richest(program: number) {
  const i = studioPatches.findIndex((p) => p.gm === program)
  return i < 0 ? program : firstStudio + i
}
