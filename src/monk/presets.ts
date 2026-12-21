import type { Monk, VoicePreset } from './schema'

type Recipe = Partial<Omit<Monk, 'name'>> & { vowel?: number; vibrato?: number; env?: number[] }
export const voices: {
  group: 'MonkSynth originals' | 'Forma voices'
  tags: string[]
  preset: VoicePreset
}[] = []
function voice(group: (typeof voices)[number]['group'], name: string, tags: string, r: Recipe) {
  const { vowel = 0.5, vibrato = 0, env = [0.003, 0.1, 1, 0.02], ...monk } = r
  const [attack, decay, sustain, release] = env
  voices.push({
    group,
    tags: tags.split(' '),
    preset: {
      monk: {
        name,
        octave: 0,
        size: 0.5,
        glide: 0.5,
        breath: 0.5,
        vibratoRate: 0.5,
        voices: 1,
        detune: 0,
        variety: 0,
        width: 0,
        echo: 0,
        echoTime: 0.5,
        level: 1,
        ...monk,
      },
      macroX: vowel,
      macroY: vibrato,
      attack,
      decay,
      sustain,
      release,
    },
  })
}
// The factory settings that ship with MonkSynth.
const original = (name: string, tags: string, r: Recipe) => voice('MonkSynth originals', name, tags, r)
original('Rabten', 'solo classic echo', { echo: 0.8 })
original('Tinley', 'solo high small slide', { size: 1, glide: 1, echo: 0.9 })
original('Dorje', 'solo low deep', { size: 0, glide: 0.4, echo: 0.3 })
original('Jamyang', 'solo dry', { size: 0.75 })
original('Ngawang', 'solo slide warm', { size: 0.25, glide: 0.8, echo: 0.6 })
original('Monastery', 'group chant low', {
  size: 0,
  glide: 0.4,
  breath: 0.034,
  voices: 3,
  detune: 23.3,
  variety: 0.178,
  echo: 0.3,
  echoTime: 0.336,
  vowel: 0.445,
  vibrato: 0.094,
  env: [0.55, 0.1, 1, 0.205],
})
const own = (name: string, tags: string, r: Recipe) => voice('Forma voices', name, tags, r)
own('Stone Chapel', 'choir wide slow ambient cinematic', {
  size: 0.35,
  glide: 0.25,
  breath: 0.3,
  voices: 8,
  detune: 19,
  variety: 0.5,
  width: 0.9,
  echo: 0.35,
  echoTime: 0.7,
  vowel: 0.42,
  vibrato: 0.12,
  env: [0.28, 0.4, 0.9, 0.7],
})
own('Morning Hum', 'soft gentle lullaby pop', {
  octave: 1,
  size: 0.6,
  glide: 0.18,
  breath: 0.12,
  voices: 2,
  detune: 6,
  width: 0.5,
  echo: 0.2,
  vowel: 0.04,
  vibrato: 0.16,
  env: [0.09, 0.2, 0.85, 0.24],
})
own('Little Sopranos', 'choir high bright children', {
  octave: 1,
  size: 1,
  glide: 0.12,
  breath: 0.45,
  voices: 6,
  detune: 14,
  variety: 0.3,
  width: 0.8,
  echo: 0.28,
  echoTime: 0.4,
  vowel: 0.55,
  vibrato: 0.2,
  env: [0.06, 0.2, 0.9, 0.3],
})
own('Yes Robot', 'hyperpop electro robotic dry', {
  size: 0.8,
  glide: 0,
  breath: 0.9,
  voices: 3,
  detune: 3,
  width: 0.4,
  vowel: 0.95,
  env: [0.003, 0.12, 0.75, 0.05],
})
own('Opera Slide', 'dramatic vibrato funny solo', {
  size: 0.4,
  glide: 0.65,
  breath: 0.35,
  vibratoRate: 0.56,
  voices: 2,
  detune: 5,
  width: 0.2,
  echo: 0.4,
  echoTime: 0.62,
  vowel: 0.5,
  vibrato: 0.62,
  env: [0.05, 0.3, 0.95, 0.18],
})
own('Cave Drone', 'dark bass drone ambient', {
  size: 0,
  glide: 0.9,
  breath: 0.05,
  voices: 5,
  detune: 28,
  variety: 0.2,
  width: 0.7,
  echo: 0.6,
  echoTime: 1,
  vowel: 0.2,
  vibrato: 0.05,
  env: [0.9, 0.5, 1, 1.4],
})
