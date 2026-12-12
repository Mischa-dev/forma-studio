// Small offline text classifier. Compare a request to labeled examples using
// TF-IDF cosine similarity. Word features carry the most weight. Letter
// trigrams allow minor spelling differences without downloading a model.
const examples: Record<string, string[]> = {
  'polish the vocals': [
    'even out my singing',
    'clean studio voice',
    'professional vocal treatment',
    'smooth vocal dynamics',
    'control harsh consonants',
    'clear polished vocals',
  ],
  'tune this naturally': [
    'singing slightly flat',
    'singing a little sharp',
    'off key',
    'keep my singing in key',
    'smooth the pitch',
    'slightly out of tune',
  ],
  'make it glitchy': [
    'glitchcore',
    'digital artifacts',
    'chopped up repeats',
    'digital skips',
    'video game glitches',
  ],
  'insert a bitcrusher': ['crusty game console', 'old arcade machine', 'pixelated', 'chiptune texture'],
  'insert a stereo chorus': [
    'thicker stereo spread',
    'widen the chords',
    'double tracked',
    'swimming stereo motion',
  ],
  'make it dreamier': [
    'floating through space',
    'floaty',
    'floating',
    'ethereal texture',
    'hazy and nostalgic',
    'celestial',
    'under the stars',
    'wide open landscape',
    'otherworldly',
    'washed out',
    'soft spacious cloud',
    'cinematic',
    'atmospheric',
    'sparkly and magical',
    'like outer space',
    'spacey',
    'like a cathedral',
    'huge hall',
    'ambient haze',
    'shoegaze',
    'distant and hazy',
    'more depth',
  ],
  'make it punchier': [
    'cut through the mix',
    'needs more bite',
    'extra impact',
    'hit harder',
    'pops out',
    'more powerful',
    'heavy hitting',
    'thick and gritty',
    'more edge',
    'in your face',
    'thicker',
    'grittier',
    'edgier',
    'chunky',
    'more intense',
    'crunchier',
  ],
  'make it brighter': [
    'a little sparkle',
    'open up the top end',
    'clearer sound',
    'shiny',
    'glossy',
    'shimmer',
    'more clarity',
    'less muddy',
    'sparkling',
    'crisp and clear',
    'too muffled',
    'glassy',
    'more detail',
    'more treble',
  ],
  'make it warmer': [
    'vintage cassette tape',
    'retro analog',
    'like an old radio',
    'dull the highs',
    'take the edge off',
    'less harsh',
    'more muffled',
    'underwater',
    'soft and muted',
    'less treble',
    'too piercing',
    'too shrill',
    'round off the highs',
    'cozy',
    'smoother',
    'like vinyl',
    'analog warmth',
    'vintage sound',
    'vintage vibe',
  ],
  humanize: [
    'less robotic',
    'more human',
    'like a real performance',
    'imperfect timing',
    'vary the velocity',
    'too mechanical',
    'played by hand',
    'slightly off grid',
    'live feel',
    'more expressive',
    'less stiff',
    'randomize timing',
  ],
  'quantize to 1/16': [
    'fix the timing',
    'right on the grid',
    'out of time',
    'even timing',
    'line up my notes',
    'clean up the timing',
    'more precise',
    'stay in time',
    'timing is off',
    'exactly on time',
    'too sloppy',
  ],
  'add swing': [
    'more bounce',
    'shuffle feel',
    'funkier rhythm',
    'more bouncy',
    'swinging shuffle',
    'syncopated feel',
    'bouncier',
  ],
  'harmonize this': [
    'second voice',
    'extra layer above',
    'second singer',
    'stack the melody',
    'backing harmonies',
    'richer voicing',
  ],
  'add delay': [
    'repeat into the distance',
    'trailing echoes',
    'trippy repeats',
    'slapback',
    'bouncing echoes',
    'let it trail off',
  ],
  'turn it down': [
    'too loud',
    'overpowering',
    'too much volume',
    'too prominent',
    'less loud',
    'keep it in the background',
  ],
  'turn it up': [
    'too quiet',
    'bring it forward',
    'barely audible',
    'hard to hear',
    'lost in the mix',
    'more prominent',
  ],
}

const ignore = new Set(
  'a an the this that these those my and for me you your can could please would give need needs make let want it to sound sounds sounding like more little slightly bit of some add feel lead bass vocals drums clip track selected synth song guitar piano on just'.split(
    ' ',
  ),
)
function terms(text: string) {
  const words = (text.match(/[a-z]+/g) || []).filter((word) => !ignore.has(word))
  const result = new Map<string, number>()
  for (const word of words) {
    result.set(word, 1)
    const padded = '_' + word + '_'
    for (let i = 0; i + 2 < padded.length; i++) result.set('#' + padded.slice(i, i + 3), 0.28)
  }
  return result
}
const documents = Object.entries(examples).flatMap(([label, lines]) =>
  lines.map((line) => ({ label, features: terms(line) })),
)
const frequency = new Map<string, number>()
for (const { features } of documents) {
  for (const feature of features.keys()) frequency.set(feature, (frequency.get(feature) ?? 0) + 1)
}
function normalize(vector: Map<string, number>) {
  let norm = 0
  for (const [term, value] of vector) {
    const weight = value * Math.log((1 + documents.length) / (1 + (frequency.get(term) || 0)))
    vector.set(term, weight)
    norm += weight * weight
  }
  for (const [term, value] of vector) vector.set(term, value / Math.sqrt(norm))
  return vector
}
for (const { features } of documents) normalize(features)

export function inferIntent(text: string) {
  if (/\d|\b(delete|remove|no|not|never|stop|undo|redo|cancel|avoid|instead|except|isn't|can't)\b/.test(text))
    return
  const query = normalize(terms(text))
  if (!query.size) return
  const scores = new Map<string, number>()
  for (const { label, features } of documents) {
    let similarity = 0
    for (const [feature, weight] of features) similarity += weight * (query.get(feature) ?? 0)
    scores.set(label, Math.max(scores.get(label) || 0, similarity))
  }
  const [best, next] = [...scores].sort((a, b) => b[1] - a[1])
  if (best[1] > 0.54 && best[1] - next[1] > 0.11) return best[0]
}
