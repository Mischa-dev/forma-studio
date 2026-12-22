// The language an AI writes for Forma. This text runs inside the sandbox, ahead
// of the person's code, and only collects plain data. See language.ts for the guide.
// Avoid backticks and dollar-brace here, since the whole file is one string.
export const prelude = String.raw`
(function (g, kind, saved, seed) {
'use strict'
const out = {}, logs = [], knobs = [], blobs = g.__keep
delete g.__keep
const music = kind === 'studio', video = kind === 'video'
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const num = (v, what) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw Error((what || 'This value') + ' must be a number, but is ' + (typeof v === 'number' ? v : JSON.stringify(v)) + '.')
  return v
}
const named = (name, what) => {
  if (typeof name !== 'string' || !name.trim()) throw Error('Give ' + what + ' a name first, such as ' + what.split(' ').pop() + "('Verse', …).")
  return name
}
const row = (key, value) => ((out[key] || (out[key] = [])).push(value), value)

// Repeatable chance: the same code always gives the same result.
let state = 0
for (const c of String(seed)) state = (Math.imul(state, 31) + c.charCodeAt(0)) | 0
const next = () => {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
Math.random = next
Date.now = () => 0
const api = {
  seed(n) { state = num(n, 'seed') | 0 },
  rand(a, b) { return a === undefined ? next() : b === undefined ? next() * a : a + next() * (b - a) },
  irand(a, b) { return Math.floor(a + next() * (b - a + 1)) },
  chance(p) { return next() < p },
  pick(list) { return list[Math.floor(next() * list.length)] },
  shuffle(list) {
    const a = [...list]
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
    return a
  },
  range(a, b, step) {
    if (b === undefined) { b = a; a = 0 }
    step = step || 1
    const list = []
    for (let i = 0; a + i * step < b - 1e-9; i++) list.push(a + i * step)
    return list
  },
  lerp: (a, b, t) => a + (b - a) * t,
  clamp: (v, a, b) => Math.min(b, Math.max(a, v)),
  /** Smooth value noise from -1 to 1, in one, two or three dimensions. */
  noise(x, y, z) {
    y = y || 0; z = z || 0
    const h = (i, j, k) => {
      let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 2147483647 ^ 61) | 0
      n = Math.imul(n ^ (n >>> 13), 1274126177)
      return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1
    }
    const f = (t) => t * t * t * (t * (t * 6 - 15) + 10)
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z)
    const u = f(x - i), v = f(y - j), w = f(z - k), L = api.lerp
    const plane = (q) => L(L(h(i, j, q), h(i + 1, j, q), u), L(h(i, j + 1, q), h(i + 1, j + 1, q), u), v)
    return w ? L(plane(k), plane(k + 1), w) : plane(k)
  },
  knob(name, value, o) {
    named(name, 'a knob'); num(value, 'The starting value of ' + name)
    o = o || {}
    const min = o.min ?? Math.min(0, value), max = o.max ?? (value > 1 ? value * 2 : 1)
    const v = typeof saved[name] === 'number' ? Math.min(max, Math.max(min, saved[name])) : value
    if (!knobs.some((k) => k.name === name)) knobs.push({ name, type: 'number', value: v, initial: value, min, max, step: o.step ?? (max - min > 20 && Number.isInteger(value) ? 1 : (max - min) / 100) })
    return v
  },
  choice(name, options, value) {
    named(name, 'a choice')
    if (!Array.isArray(options) || !options.length) throw Error('choice(' + JSON.stringify(name) + ') needs a list of options.')
    const v = options.includes(saved[name]) ? saved[name] : value ?? options[0]
    if (!knobs.some((k) => k.name === name)) knobs.push({ name, type: 'choice', value: v, initial: value ?? options[0], options })
    return v
  },
  toggle(name, value) {
    named(name, 'a toggle')
    const v = typeof saved[name] === 'boolean' ? saved[name] : !!value
    if (!knobs.some((k) => k.name === name)) knobs.push({ name, type: 'toggle', value: v, initial: !!value })
    return v
  },
  colorKnob(name, value) {
    named(name, 'a color')
    const v = /^#[0-9a-f]{6}$/i.test(saved[name] || '') ? saved[name] : api.color(value)
    if (!knobs.some((k) => k.name === name)) knobs.push({ name, type: 'color', value: v, initial: api.color(value) })
    return v
  },
  /** Something too long to print, kept exactly as it is in the project. */
  held: (token) => ({ held: String(token) }),
  /** Set any project setting by its own name. */
  set(values) { Object.assign(out, values); return out },
  /** Draw sound with a formula. Gives an audio recording to use in a clip, sampler or pad. */
  wave(name, seconds, fn, o) {
    named(name, 'a sound'); num(seconds, 'The length of ' + name)
    const rate = (o && o.rate) || 44100, n = Math.round(seconds * rate)
    if (n < 1 || n > 30 * 48000) throw Error('Keep a sound between 0 and 30 seconds.')
    const first = fn(0, 0), stereo = Array.isArray(first)
    const pcm = new Int16Array(n * (stereo ? 2 : 1))
    const cut = (v) => Math.max(-1, Math.min(1, v || 0)) * 32767
    for (let i = 0; i < n; i++) {
      const v = fn(i / rate, i)
      if (stereo) { pcm[2 * i] = cut(v[0]); pcm[2 * i + 1] = cut(v[1]) } else pcm[i] = cut(v)
    }
    return { wave: name, rate, channels: stereo ? 2 : 1, seconds: n / rate, blob: blobs(pcm.buffer) }
  },
  /** Draw a picture with a formula. fn(x, y) runs from 0 to 1 and returns [r, g, b, a] from 0 to 1, or a color. */
  pixels(name, w, h, fn) {
    named(name, 'a picture')
    if (!(w >= 1 && h >= 1 && w * h <= 2048 * 1024)) throw Error('Keep a drawn picture under 2 million pixels, for example 1024 × 1024. Scale it up on the canvas.')
    w = Math.round(w); h = Math.round(h)
    // Colors count to 255 or to 1, whichever the formula uses. So does the opacity, on its own.
    const raw = new Float32Array(w * h * 4)
    let top = 0, solid = 0
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
      let c = fn((x + 0.5) / w, (y + 0.5) / h, x, y)
      if (typeof c === 'string') { const s = api.color(c); c = [parseInt(s.slice(1, 3), 16) / 255, parseInt(s.slice(3, 5), 16) / 255, parseInt(s.slice(5, 7), 16) / 255] }
      if (typeof c === 'number') c = [c, c, c]
      raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2]; raw[i + 3] = c[3] ?? -1
      top = Math.max(top, c[0], c[1], c[2]); solid = Math.max(solid, c[3] ?? 0)
    }
    const data = new Uint8ClampedArray(raw.length), color = top > 1.5 ? 1 : 255, alpha = solid > 1.5 ? 1 : 255
    for (let i = 0; i < raw.length; i++) data[i] = i % 4 < 3 ? raw[i] * color : raw[i] === -1 ? 255 : raw[i] * alpha
    return { pixels: name, w, h, blob: blobs(data.buffer) }
  },
  hsl(h, s, l) {
    h = ((h % 360) + 360) % 360; s = s > 1 ? s / 100 : s; l = l > 1 ? l / 100 : l
    const f = (n) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }
    return '#' + [f(0), f(8), f(4)].map((v) => Math.round(255 * Math.min(1, Math.max(0, v))).toString(16).padStart(2, '0')).join('')
  },
  /** Read #rgb, #rrggbb, rgb(…) and common names as #rrggbb. */
  color(v) {
    if (typeof v !== 'string') throw Error('A color looks like #ff8800, but this is ' + JSON.stringify(v) + '.')
    const s = v.trim().toLowerCase()
    if (/^#[0-9a-f]{6}$/.test(s)) return s
    if (/^#[0-9a-f]{8}$/.test(s)) return s.slice(0, 7)
    if (/^#[0-9a-f]{3}$/.test(s)) return '#' + [...s.slice(1)].map((c) => c + c).join('')
    const n = (s.match(/[\d.]+/g) || []).map(Number)
    if (/^rgba?\(/.test(s) && n.length >= 3) return '#' + n.slice(0, 3).map((x) => Math.min(255, Math.round(x)).toString(16).padStart(2, '0')).join('')
    if (/^hsla?\(/.test(s) && n.length >= 3) return api.hsl(n[0], n[1] / 100, n[2] / 100)
    const names = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', gray: '#808080', grey: '#808080', cyan: '#00ffff', magenta: '#ff00ff', brown: '#a52a2a', gold: '#ffd700', navy: '#000080', teal: '#008080', lime: '#00ff00', silver: '#c0c0c0' }
    if (names[s]) return names[s]
    throw Error('I can’t read the color ' + JSON.stringify(v) + '. Write it like #ff8800.')
  },
  mixColor(a, b, t) {
    a = api.color(a); b = api.color(b)
    return '#' + [1, 3, 5].map((i) => Math.round(api.lerp(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), t)).toString(16).padStart(2, '0')).join('')
  },
  print(...v) { if (logs.length < 200) logs.push(v.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' ').slice(0, 2000)) },
}
/** A color for a layer, which can also be one that only wide color screens show. */
const inkOf = (v) => /^color\(display-p3 [\d.]+ [\d.]+ [\d.]+\)$/.test(v) ? v : api.color(v)
g.console = { log: api.print, info: api.print, warn: api.print, error: api.print }

// ---------------------------------------------------------------- Music
const letters = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
function pitch(v) {
  if (typeof v === 'number') return v
  const m = /^([a-g])([#b♯♭]*)(-?\d)?$/i.exec(String(v).trim())
  if (!m) throw Error(JSON.stringify(v) + ' isn’t a note. Write C4, F#3 or Bb2, or a number from 0 to 127. C4 is 60.')
  const shift = [...m[2]].reduce((n, c) => n + (c === '#' || c === '♯' ? 1 : -1), 0)
  return letters[m[1].toLowerCase()] + shift + 12 * (Number(m[3] ?? 4) + 1)
}
const hits = { bd: 36, kick: 36, k: 36, sd: 38, snare: 38, sn: 38, s: 38, hh: 42, hat: 42, ch: 42, closedhat: 42, oh: 46, openhat: 46, cp: 39, clap: 39, rim: 37, rs: 37, pedalhat: 44, ph: 44, snare2: 40, lt: 45, lowtom: 45, mt: 47, midtom: 47, ht: 50, hitom: 50, floortom: 41, cr: 49, crash: 49, rd: 51, ride: 51, china: 52, ridebell: 53, splash: 55, cb: 56, cowbell: 56, crash2: 57, ride2: 59 }
const drumOf = (v) => {
  if (typeof v === 'number') return v
  const n = hits[String(v).toLowerCase().replace(/[ _-]/g, '')]
  if (n === undefined) throw Error('No drum is called ' + JSON.stringify(v) + '. Use ' + 'kick, snare, clap, rim, hat, openhat, pedalhat, lowtom, midtom, hitom, floortom, crash, ride, ridebell, splash, china, cowbell.')
  return n
}
const shapes = CHORDS
function chord(symbol, o) {
  o = o || {}
  const [name, slash] = String(symbol).split('/')
  const m = /^([A-Ga-g][#b♯♭]?)(.*)$/.exec(name.trim())
  if (!m) throw Error(JSON.stringify(symbol) + ' isn’t a chord. Try Am7, F#maj7 or C/E.')
  const alt = { maj: '', major: '', min: 'm', minor: 'm', '-': 'm', M7: 'maj7', '-7': 'm7', min7: 'm7', M9: 'maj9', sus: 'sus4', '+': 'aug', '°': 'dim', o: 'dim', 'ø': 'm7b5' }
  const q = Object.hasOwn(shapes, m[2]) ? m[2] : alt[m[2]]
  if (q === undefined) throw Error('I don’t know the chord ' + JSON.stringify(symbol) + '. Endings I know: ' + Object.keys(shapes).filter(Boolean).join(' ') + '.')
  const octave = o.octave ?? 4, root = pitch(m[1] + octave)
  let notes = shapes[q].map((n) => root + n)
  for (let i = 0; i < (o.inversion || 0); i++) notes = [...notes.slice(1), notes[0] + 12]
  if (o.open && notes.length > 2) notes = notes.map((n, i) => i === 1 ? n + 12 : n).sort((a, b) => a - b)
  if (o.near !== undefined) {
    const goal = pitch(o.near)
    notes = notes.map((n) => { while (n - goal > 6) n -= 12; while (goal - n > 6) n += 12; return n }).sort((a, b) => a - b)
  }
  if (slash || o.bass) {
    const low = pitch((slash || m[1]) + (o.bass === true || !o.bass ? octave - 1 : o.bass))
    notes = [low, ...notes.filter((n) => n !== low)]
  }
  return notes
}
const modes = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], locrian: [0, 1, 3, 5, 6, 8, 10], harmonicminor: [0, 2, 3, 5, 7, 8, 11], melodicminor: [0, 2, 3, 5, 7, 9, 11], pentatonic: [0, 2, 4, 7, 9], minorpentatonic: [0, 3, 5, 7, 10], blues: [0, 3, 5, 6, 7, 10], wholetone: [0, 2, 4, 6, 8, 10], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }
/** scale('F minor', 5) is the note five steps above F4. Leave out the step for a function. */
function scale(name, step, octave) {
  const m = /^([A-Ga-g][#b♯♭]?)(-?\d)?\s*(.*)$/.exec(String(name).trim())
  const list = m && modes[(m[3] || 'major').toLowerCase().replace(/[ _-]|scale/g, '')]
  if (!list) throw Error('I don’t know the scale ' + JSON.stringify(name) + '. Try F minor, D dorian or ' + Object.keys(modes).join(', ') + '.')
  const root = pitch(m[1] + (octave ?? m[2] ?? 4))
  const at = (n) => root + 12 * Math.floor(n / list.length) + list[((n % list.length) + list.length) % list.length]
  return step === undefined ? at : at(step)
}

// Notes are [pitch, start, length, loudness]. Beats are quarter notes.
const isNote = (v) => Array.isArray(v) && v.length >= 2 && v.length <= 4 && (typeof v[0] === 'number' || typeof v[0] === 'string') && v.slice(1).every((x) => typeof x === 'number')
const flat = (v, list) => {
  list = list || []
  if (v === undefined || v === null || v === false) return list
  if (isNote(v)) list.push([pitch(v[0]), v[1], v[2] ?? 0.25, v[3] ?? 0.8])
  else if (Array.isArray(v)) for (const x of v) flat(x, list)
  else if (isObj(v) && 'pitch' in v) list.push([pitch(v.pitch), v.start ?? 0, v.duration ?? 0.25, v.velocity ?? 0.8])
  else throw Error('A note looks like [pitch, start, length, loudness], such as ["C4", 0, 1, 0.8]. This isn’t one: ' + (JSON.stringify(v) || String(v)).slice(0, 80))
  return list
}
const ends = (notes) => notes.reduce((n, x) => Math.max(n, x[1] + x[2]), 0)
const euclid = (hits, steps, turn) => Array.from({ length: steps }, (_, i) => ((((i + (turn || 0)) % steps + steps) % steps) * hits) % steps < hits)

// Mini notation, as used by Strudel and TidalCycles.
function mini(text, o) {
  o = isObj(o) ? o : { length: o }
  const src = String(text), read = o.drums ? drumOf : pitch
  let i = 0
  const fail = (why) => { throw Error(why + ' in the pattern ' + JSON.stringify(src) + ' at character ' + (i + 1) + '.') }
  const space = () => { while (/[\s|]/.test(src[i] || '')) i++ }
  const number = () => { const m = /^-?\d*\.?\d+/.exec(src.slice(i)); if (!m) fail('A number is missing'); i += m[0].length; return Number(m[0]) }
  function group(close) {
    const layers = [[]]
    for (;;) {
      space()
      if (i >= src.length) { if (close) fail(JSON.stringify(close) + ' is missing'); break }
      if (src[i] === close) { i++; break }
      if (src[i] === ',') { i++; layers.push([]); continue }
      const list = layers[layers.length - 1]
      if (src[i] === '!' ) { i++; if (list.length) list.push(list[list.length - 1]); continue }
      if (src[i] === '_') { i++; if (list.length) list[list.length - 1] = { ...list[list.length - 1], weight: list[list.length - 1].weight + 1 }; continue }
      list.push(...step())
    }
    return layers
  }
  function step() {
    let n
    const c = src[i]
    if (c === '[') { i++; n = { type: 'group', layers: group(']') } }
    else if (c === '<') { i++; n = { type: 'turn', layers: group('>') } }
    else if (c === '~' || c === '-' && !/\d/.test(src[i + 1] || '')) { i++; n = { type: 'rest' } }
    else {
      const m = /^[A-Za-z0-9#♯♭.]+/.exec(src.slice(i))
      if (!m) fail('I can’t read ' + JSON.stringify(c))
      i += m[0].length
      n = { type: 'note', value: read(/^\d+(\.\d+)?$/.test(m[0]) ? Number(m[0]) : m[0]) }
    }
    n.weight = 1
    let copies = 1
    for (;;) {
      const op = src[i]
      if (op === '*') { i++; n = { type: 'fast', by: number(), child: n, weight: n.weight } }
      else if (op === '/') { i++; n = { type: 'fast', by: 1 / number(), child: n, weight: n.weight } }
      else if (op === '@') { i++; n.weight = number() }
      else if (op === ':') { i++; n.level = number(); n = { type: 'level', by: n.level, child: n, weight: n.weight } }
      else if (op === '?') { i++; n = { type: 'maybe', by: /[\d.]/.test(src[i] || '') ? number() : 0.5, child: n, weight: n.weight } }
      else if (op === '!' && /\d/.test(src[i + 1] || '')) { i++; copies = number() }
      else if (op === '(') {
        i++
        const v = []
        while (src[i] !== ')') { space(); v.push(number()); space(); if (src[i] === ',') i++; else if (src[i] !== ')') fail('")" is missing') }
        i++
        n = { type: 'euclid', v, child: n, weight: n.weight }
      } else break
    }
    return Array.from({ length: copies }, () => n)
  }
  const tree = { type: 'group', layers: group('') }
  const list = []
  // cycle counts how often this part has come round, so < > can take turns.
  function play(n, from, to, cycle, level) {
    if (list.length > 40000) fail('Too many notes')
    const size = to - from
    if (n.type === 'note') list.push([n.value, from, size * (o.gate ?? 1), level])
    else if (n.type === 'level') play(n.child, from, to, cycle, Math.min(1, n.by))
    else if (n.type === 'maybe') { if (next() >= n.by) play(n.child, from, to, cycle, level) }
    else if (n.type === 'group') for (const layer of n.layers) {
      const sum = layer.reduce((a, x) => a + x.weight, 0)
      let at = 0
      for (const x of layer) { play(x, from + size * at / sum, from + size * (at + x.weight) / sum, cycle, level); at += x.weight }
    }
    else if (n.type === 'turn') for (const layer of n.layers) { if (layer.length) play(layer[((cycle % layer.length) + layer.length) % layer.length], from, to, Math.floor(cycle / layer.length), level) }
    else if (n.type === 'fast') {
      // Follow the part across cycles, so x/2 plays its first half and then its second.
      const a = cycle * n.by, b = (cycle + 1) * n.by
      for (let k = Math.floor(a + 1e-9); k < b - 1e-9; k++) {
        const x = from + size * (k - a) / n.by, y = from + size * (k + 1 - a) / n.by
        const before = list.length
        play(n.child, x, y, k, level)
        for (let q = list.length - 1; q >= before; q--) if (list[q][1] < from - 1e-9 || list[q][1] >= to - 1e-9) list.splice(q, 1)
      }
    } else if (n.type === 'euclid') {
      const [k, s, turn] = n.v, on = euclid(k, s, turn)
      on.forEach((yes, j) => { if (yes) play(n.child, from + size * j / s, from + size * (j + 1) / s, cycle, level) })
    }
  }
  const length = o.length ?? barLength(), cycles = o.cycles ?? 1
  for (let c = 0; c < cycles; c++) play(tree, c * length, (c + 1) * length, c, o.velocity ?? 0.8)
  return list.sort((a, b) => a[1] - b[1] || a[0] - b[0])
}

const meters = [{ bar: 1, beat: 0, size: 4 }]
const barLength = () => meters[0].size
const parseMeter = (v) => {
  const m = /^(\d+)\s*\/\s*(2|4|8|16)$/.exec(String(v))
  if (!m) throw Error('Write a time signature like 4/4 or 6/8.')
  return [Number(m[1]), Number(m[2])]
}
/** The beat where a bar starts. Bars count from 1. */
const bar = (n) => { num(n, 'A bar'); const m = [...meters].reverse().find((x) => n >= x.bar) || meters[0]; return m.beat + (n - m.bar) * m.size }
const bars = (n, from) => (from === undefined ? n * barLength() : bar(from + n) - bar(from))

const playing = new Set(PLAYER)
const songApi = {
  pitch, chord, scale, mini, euclid, bar, bars,
  drum: drumOf,
  song(o) {
    const { meter, loop, ...rest } = o || {}
    if (meter) {
      const [beats, unit] = parseMeter(meter)
      out.beats = beats; out.beatUnit = unit
      meters[0].size = (4 * beats) / unit
    }
    if (loop) { out.loopStart = loop[0]; out.loopEnd = loop[1] }
    Object.assign(out, rest)
  },
  tempo(beat, bpm, o) { return row('tempos', { beat, bpm, ...o }) },
  meterAt(n, value) {
    const [beats, unit] = parseMeter(value), beat = bar(n)
    meters.push({ bar: n, beat, size: (4 * beats) / unit }); meters.sort((a, b) => a.bar - b.bar)
    return row('meters', { beat, beats, unit })
  },
  /** chords(1, 'Fm9 | Dbmaj7 | Ab Eb/G') writes one bar per cell from bar 1. A list of [beat, length, name] also works. */
  chords(from, text) {
    if (Array.isArray(from)) return from.map(([beat, duration, name]) => row('chords', { beat, duration, chord: name }))
    let at = from
    for (const cell of String(text).split('|').map((s) => s.trim())) {
      const names = cell.split(/\s+/).filter(Boolean)
      names.forEach((name, i) => {
        if (name === '%' || name === '-') { const last = out.chords && out.chords[out.chords.length - 1]; if (last) last.duration += bars(1, at) / names.length; return }
        row('chords', { beat: bar(at) + (bars(1, at) * i) / names.length, duration: bars(1, at) / names.length, chord: name })
      })
      at++
    }
    return out.chords
  },
  marker(name, beat, color) { return row('markers', { name, beat, color: color ? inkOf(color) : undefined }) },
  bus(name, o) { return row('buses', { name: named(name, 'a bus'), ...o }) },
  folder(name, o) { return row('folders', { name: named(name, 'a folder'), ...o }) },
  scene(name, o) { return row('scenes', { name: named(name, 'a scene'), ...o }) },
  fx: (type, params, o) => ({ type, params: params || {}, ...o }),
  send: (to, level, o) => ({ id: to && to.name ? to.name : to, level, ...o }),
  track(name, o, clips) {
    named(name, 'a track')
    if (Array.isArray(o)) { clips = o; o = {} }
    const t = { name, ...o }
    if (t.output && t.output.name) t.output = t.output.name
    if (t.folder && t.folder.name) t.folder = t.folder.name
    t.clips = (clips || t.clips || []).flat(4).filter(Boolean)
    for (const c of t.clips) if (!isObj(c) || (!c.notes && !c.audio && !c.player)) throw Error('Track ' + name + ' takes a list of clips, made with clip(), audio() or player().')
    t.clip = undefined
    Object.defineProperty(t, 'clip', { value: (...a) => { const c = songApi.clip(...a); t.clips.push(c); return c } })
    return row('tracks', t)
  },
  clip(name, o, notes, more) {
    named(name, 'a clip')
    if (typeof o === 'number') o = { start: o }
    if (Array.isArray(o)) { notes = o; o = {} }
    // Settings can come before the notes or after them.
    const { times, ...c } = { name, start: 0, ...o, ...more }
    const n = notes === undefined ? c.notes || [] : notes
    c.notes = isObj(n) && 'held' in n ? n : flat(n)
    if (c.duration === undefined) c.duration = Math.max(1, Math.ceil((ends(Array.isArray(c.notes) ? c.notes : []) - 0.2) / barLength())) * barLength()
    if (times) { c.loop = c.duration; c.duration *= times }
    return c
  },
  audio(name, source, o) {
    const c = { name: named(name, 'a recording'), start: 0, notes: [], ...(typeof o === 'number' ? { start: o } : o), audio: source }
    if (Array.isArray(c.notes)) c.notes = flat(c.notes)
    return c
  },
  player(name, role, o) {
    const part = { name: named(name, 'a player'), start: 0, duration: bars(4), notes: [], player: { role } }
    for (const [k, v] of Object.entries(o || {})) (playing.has(k) ? part.player : part)[k] = v
    return part
  },
  /** drums({ kick: 'x...x...', snare: '....x...' }) with x hit, X accent, o soft, . rest. */
  drums(rows, o) {
    o = o || {}
    const list = []
    for (const [name, text] of Object.entries(rows)) {
      const steps = Array.isArray(text) ? text : [...String(text).replace(/[\s|]/g, '')]
      const step = o.step ?? 0.25
      steps.forEach((s, i) => {
        const level = typeof s === 'number' ? s : typeof s === 'boolean' ? (s ? 0.8 : 0) : s === 'X' ? 1 : s === 'x' ? 0.8 : s === 'o' ? 0.45 : /[1-9]/.test(s) ? Number(s) / 9 : 0
        if (level) list.push([drumOf(name), i * step + (i % 2 ? (o.swing || 0) * step * 0.66 : 0), step, level])
      })
    }
    return list
  },
  transpose: (notes, by) => flat(notes).map(([p, ...r]) => [p + by, ...r]),
  shift: (notes, by) => flat(notes).map(([p, s, ...r]) => [p, s + by, ...r]),
  stretch: (notes, by) => flat(notes).map(([p, s, d, v]) => [p, s * by, d * by, v]),
  repeat(notes, times, length) {
    const n = flat(notes), size = length ?? Math.max(1, Math.ceil(ends(n) / barLength() - 1e-6)) * barLength()
    return api.range(times).flatMap((k) => n.map(([p, s, d, v]) => [p, s + k * size, d, v]))
  },
  reverse(notes, length) { const n = flat(notes), size = length ?? ends(n); return n.map(([p, s, d, v]) => [p, Math.max(0, size - s - d), d, v]) },
  invert(notes, around) { const c = pitch(around); return flat(notes).map(([p, ...r]) => [2 * c - p, ...r]) },
  /** Loosen timing by up to time beats and loudness by up to level. */
  humanize(notes, o) {
    o = o || {}
    const gauss = () => (next() + next() + next() - 1.5) / 1.5
    return flat(notes).map(([p, s, d, v]) => [p, Math.max(0, s + gauss() * (o.time ?? 0.02)), d, api.clamp(v + gauss() * (o.level ?? 0.08), 0.02, 1)])
  },
  swing: (notes, amount, step) => { step = step || 0.25; return flat(notes).map(([p, s, d, v]) => { const k = Math.round(s / step); return [p, Math.abs(s / step - k) < 0.05 && k % 2 ? s + step * (amount ?? 0.3) * 0.66 : s, d, v] }) },
  strum: (pitches, start, length, o) => { o = o || {}; const list = typeof pitches === 'string' ? chord(pitches, o) : pitches; return (o.up ? [...list].reverse() : list).map((p, i) => [pitch(p), start + i * (o.gap ?? 0.03), Math.max(0.05, length - i * (o.gap ?? 0.03)), o.velocity ?? 0.8]) },
  arp(pitches, o) {
    o = o || {}
    const list = (typeof pitches === 'string' ? chord(pitches, o) : pitches).map(pitch), step = o.step ?? 0.25
    const line = o.order === 'down' ? [...list].reverse() : o.order === 'updown' ? [...list, ...list.slice(1, -1).reverse()] : list
    return api.range(Math.round((o.length ?? barLength()) / step)).map((i) => [o.order === 'random' ? api.pick(list) : line[i % line.length], (o.start || 0) + i * step, step * (o.gate ?? 0.9), (o.velocity ?? 0.75) * (i % 4 ? 0.85 : 1)])
  },
  curve(from, to, a, b, o) {
    const n = (o && o.points) || 9, bend = (o && o.bend) || 1
    return api.range(n).map((i) => [api.lerp(from, to, i / (n - 1)), api.lerp(a, b, (i / (n - 1)) ** bend)])
  },
}

// ------------------------------------------------- Photo, Video and Boards
let groups = [], W = 1600, H = 1600
function fix(p, type) {
  const q = { ...p }
  if (typeof q.fill === 'string') { if (q.fill === 'none') q.fill = false; else { q.color = q.fill; q.fill = true } }
  else if (isObj(q.fill) && q.fill.kind) { q.ink = q.fill; q.fill = true }
  if (typeof q.stroke === 'string') { q.strokeColor = q.stroke; if (q.outline === undefined) q.outline = 2 } else if (isObj(q.stroke)) { q.strokeInk = q.stroke }
  delete q.stroke
  if (q.strokeWidth !== undefined) { q.outline = q.strokeWidth; delete q.strokeWidth }
  if (q.width !== undefined) { q.w = q.width; delete q.width }
  if (q.height !== undefined) { q.h = q.height; delete q.height }
  const w = q.w, h = q.h
  if (q.left !== undefined && q.right !== undefined && w === undefined) q.w = W - q.left - q.right
  if (q.top !== undefined && q.bottom !== undefined && h === undefined) q.h = H - q.top - q.bottom
  const edge = (a, b, size, full) => { if (size === undefined) throw Error('Give ' + (q.name || type) + ' a width and height (w and h) to place it by its edges.'); return a !== undefined ? a + size / 2 : full - b - size / 2 }
  if (q.left !== undefined || q.right !== undefined) q.x = edge(q.left, q.right, q.w, W)
  if (q.top !== undefined || q.bottom !== undefined) q.y = edge(q.top, q.bottom, q.h, H)
  for (const k of ['left', 'right', 'top', 'bottom']) delete q[k]
  for (const k of ['color', 'strokeColor', 'shadowColor', 'textBox']) if (typeof q[k] === 'string') q[k] = inkOf(q[k])
  if (Array.isArray(q.colors)) q.colors = q.colors.map(inkOf)
  return q
}
function layer(type, name, props) {
  named(name, 'a layer')
  const p = fix({ name, ...props }, type)
  const q = { type, ...p }
  if (groups.length && q.group === undefined) {
    const [outer, ...within] = groups
    q.group = outer.id; q.groupName = outer.name
    if (within.length) q.nest = within.map((n) => ({ ...n }))
  }
  if (inside) { inside.push(q); return q }
  return row('items', q)
}
let inside = null
const gradient = (kind) => (colors, o) => {
  o = isObj(o) ? o : { angle: o }
  const list = colors.map((c, i) => Array.isArray(c) ? { pos: c[0], color: inkOf(c[1]), alpha: c[2] ?? 1 } : { pos: i / Math.max(1, colors.length - 1), color: inkOf(c), alpha: 1 })
  return { kind, angle: o.angle ?? 0, ...(o.a ? { a: o.a, b: o.b } : {}), stops: list }
}
const keyframe = (at, values, ease) => ({ at, ease: ease || 'smooth', values })

// A small reader for the SVG that AI models write: shapes, groups, transforms and gradients.
function readSvg(text) {
  const root = { tag: 'root', a: {}, kids: [] }, open = [root], ids = {}
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  let m
  while ((m = re.exec(text))) {
    const top = open[open.length - 1]
    if (m[6] !== undefined) { top.text = (top.text || '') + m[6]; continue }
    if (!m[3]) continue
    const tag = m[3].toLowerCase().replace(/^svg:/, '')
    if (m[2]) { for (let i = open.length - 1; i > 0; i--) if (open[i].tag === tag) { open.length = i; break } continue }
    const a = {}
    for (const v of m[4].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[v[1].toLowerCase()] = v[2] ?? v[3]
    for (const v of (a.style || '').split(';')) { const k = v.indexOf(':'); if (k > 0) a[v.slice(0, k).trim().toLowerCase()] = v.slice(k + 1).trim() }
    const n = { tag, a, kids: [] }
    if (a.id) ids[a.id] = n
    top.kids.push(n)
    if (!m[5]) open.push(n)
  }
  return { root, ids }
}
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]
function matrix(text) {
  let m = [1, 0, 0, 1, 0, 0]
  for (const t of String(text || '').matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
    const v = (t[2].match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || []).map(Number), r = ((v[0] || 0) * Math.PI) / 180
    const k = t[1].toLowerCase()
    if (k === 'matrix') m = mul(m, v)
    else if (k === 'translate') m = mul(m, [1, 0, 0, 1, v[0], v[1] || 0])
    else if (k === 'scale') m = mul(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0])
    else if (k === 'rotate') { const c = Math.cos(r), s = Math.sin(r), x = v[1] || 0, y = v[2] || 0; m = mul(m, [c, s, -s, c, x - c * x + s * y, y - s * x - c * y]) }
    else if (k === 'skewx') m = mul(m, [1, 0, Math.tan(r), 1, 0, 0])
    else if (k === 'skewy') m = mul(m, [1, Math.tan(r), 0, 1, 0, 0])
  }
  return m
}
function svg(name, text, o) {
  named(name, 'a drawing')
  o = o || {}
  const { root, ids } = readSvg(String(text)), base = root.kids.find((k) => k.tag === 'svg')
  if (!base) throw Error('svg() needs a drawing that starts with <svg …>.')
  const size = (s) => parseFloat(s) || 0
  const box = (base.a.viewbox || '').split(/[\s,]+/).map(Number)
  const vb = box.length === 4 ? box : [0, 0, size(base.a.width) || W, size(base.a.height) || H]
  const q = fix({ name, ...o }, 'drawing')
  const w = q.w ?? (q.h ? (q.h * vb[2]) / vb[3] : W), h = q.h ?? (w * vb[3]) / vb[2], x = q.x ?? W / 2, y = q.y ?? H / 2
  const k = Math.min(w / vb[2], h / vb[3])
  const start = [k, 0, 0, k, x - (vb[0] + vb[2] / 2) * k, y - (vb[1] + vb[3] / 2) * k]
  const { w: _w, h: _h, x: _x, y: _y, name: _n, ...rest } = q
  let count = 0, skipped = {}
  const look = ['fill', 'stroke', 'stroke-width', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'stroke-linecap', 'stroke-linejoin', 'font-size', 'font-family', 'font-weight', 'text-anchor', 'color']
  const paint = (v, s, bounds) => {
    const url = /url\(\s*['"]?#([^)'"]+)/.exec(v)
    if (!url) return api.color(v === 'currentColor' ? s.color || '#000000' : v)
    let n = ids[url[1]]
    if (!n) return '#000000'
    const stops = (n.kids.length ? n : ids[(n.a['xlink:href'] || n.a.href || '').slice(1)] || n).kids.filter((c) => c.tag === 'stop')
    if (!stops.length) return '#000000'
    const list = stops.map((c, i) => [/%/.test(c.a.offset || '') ? parseFloat(c.a.offset) / 100 : parseFloat(c.a.offset ?? i), c.a['stop-color'] || '#000000', parseFloat(c.a['stop-opacity'] ?? 1)])
    if (n.tag === 'radialgradient') return api.radial(list)
    const f = (v, d) => (v === undefined ? d : /%/.test(v) ? parseFloat(v) / 100 : parseFloat(v))
    const angle = (Math.atan2(f(n.a.y2, 0) - f(n.a.y1, 0), f(n.a.x2, 1) - f(n.a.x1, 0)) * 180) / Math.PI
    return api.linear(list.length > 1 ? list : [list[0], list[0]], angle)
  }
  const line = (n) => {
    const a = n.a, v = (key, d) => size(a[key]) || d || 0
    if (n.tag === 'path') return a.d
    if (n.tag === 'rect') {
      const x = v('x'), y = v('y'), w = v('width'), h = v('height'), rx = Math.min(v('rx', v('ry')), w / 2), ry = Math.min(v('ry', v('rx')), h / 2)
      if (!w || !h) return ''
      return rx && ry ? 'M' + (x + rx) + ' ' + y + 'H' + (x + w - rx) + 'A' + rx + ' ' + ry + ' 0 0 1 ' + (x + w) + ' ' + (y + ry) + 'V' + (y + h - ry) + 'A' + rx + ' ' + ry + ' 0 0 1 ' + (x + w - rx) + ' ' + (y + h) + 'H' + (x + rx) + 'A' + rx + ' ' + ry + ' 0 0 1 ' + x + ' ' + (y + h - ry) + 'V' + (y + ry) + 'A' + rx + ' ' + ry + ' 0 0 1 ' + (x + rx) + ' ' + y + 'Z' : 'M' + x + ' ' + y + 'H' + (x + w) + 'V' + (y + h) + 'H' + x + 'Z'
    }
    if (n.tag === 'circle' || n.tag === 'ellipse') {
      const x = v('cx'), y = v('cy'), rx = v('rx', v('r')), ry = v('ry', v('r'))
      return rx && ry ? 'M' + (x - rx) + ' ' + y + 'A' + rx + ' ' + ry + ' 0 1 1 ' + (x + rx) + ' ' + y + 'A' + rx + ' ' + ry + ' 0 1 1 ' + (x - rx) + ' ' + y + 'Z' : ''
    }
    if (n.tag === 'line') return 'M' + v('x1') + ' ' + v('y1') + 'L' + v('x2') + ' ' + v('y2')
    if (n.tag === 'polyline' || n.tag === 'polygon') return a.points ? 'M' + a.points.trim() + (n.tag === 'polygon' ? 'Z' : '') : ''
  }
  const entity = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  const words = (n) => entity(((n.text || '') + n.kids.map(words).join(' ')).replace(/\s+/g, ' ').trim())
  function walk(n, m, s, alpha) {
    if (['defs', 'title', 'desc', 'metadata', 'style', 'symbol', 'clippath', 'mask', 'filter', 'lineargradient', 'radialgradient'].includes(n.tag)) return
    if (n.a.display === 'none' || n.a.visibility === 'hidden') return
    const style = { ...s }
    for (const key of look) if (n.a[key] !== undefined && n.a[key] !== 'inherit') style[key] = n.a[key]
    const at = mul(m, matrix(n.a.transform)), o = alpha * (n.a.opacity === undefined ? 1 : parseFloat(n.a.opacity))
    if (n.a.filter || n.a.mask || n.a['clip-path']) skipped[n.a.filter ? 'filters' : 'masks'] = 1
    if (n.tag === 'use') {
      const t = ids[(n.a['xlink:href'] || n.a.href || '').slice(1)]
      if (t) walk(t.tag === 'symbol' ? { ...t, tag: 'g' } : t, mul(at, [1, 0, 0, 1, size(n.a.x), size(n.a.y)]), style, o)
      return
    }
    const scale = Math.sqrt(Math.abs(at[0] * at[3] - at[1] * at[2])), title = n.a.id || n.a['data-name'] || name + ' ' + ++count
    if (n.tag === 'text') {
      const px = (size(style['font-size']) || 16) * scale, t = words(n)
      if (!t) return
      const anchor = style['text-anchor'], wide = Math.max(px, t.length * px * 0.62), sx = size(n.a.x), sy = size(n.a.y)
      const X = at[0] * sx + at[2] * sy + at[4], Y = at[1] * sx + at[3] * sy + at[5], angle = (Math.atan2(at[1], at[0]) * 180) / Math.PI
      layer('text', title, { ...rest, text: t, size: px, weight: { bold: 700, normal: 400 }[style['font-weight']] || size(style['font-weight']) || 400, align: anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left', color: style.fill && style.fill !== 'none' && !/url/.test(style.fill) ? style.fill : '#000000', w: wide, h: px * 1.3, x: X + (anchor === 'middle' ? 0 : anchor === 'end' ? -wide / 2 : wide / 2), y: Y - px * 0.32, rotation: angle, opacity: o * (rest.opacity ?? 1) })
      return
    }
    const d = line(n)
    if (d) {
      const fill = style.fill ?? '#000000', stroke = style.stroke, p = { ...rest, d, matrix: at, opacity: o * (rest.opacity ?? 1) }
      if (fill === 'none' || n.tag === 'line') p.fill = false
      else { p.fill = paint(fill, style); if (style['fill-opacity']) p.fillAlpha = parseFloat(style['fill-opacity']) }
      if (stroke && stroke !== 'none') { p.stroke = paint(stroke, style); p.outline = (size(style['stroke-width']) || 1) * scale; p.cap = style['stroke-linecap']; p.join = style['stroke-linejoin']; if (style['stroke-opacity']) p.strokeAlpha = parseFloat(style['stroke-opacity']) }
      else p.outline = 0
      if (style['fill-rule']) p.rule = style['fill-rule']
      if (p.fill !== false || p.outline) layer('path', title, p)
    } else if (n.tag === 'image') skipped.pictures = 1
    for (const c of n.kids) walk(c, at, style, o)
  }
  const made = api.group(name, () => { for (const c of base.kids) walk(c, start, { ...base.a.fill ? { fill: base.a.fill } : {}, ...base.a.stroke ? { stroke: base.a.stroke } : {}, ...base.a['stroke-width'] ? { 'stroke-width': base.a['stroke-width'] } : {} }, 1) })
  if (Object.keys(skipped).length) api.print('svg ' + name + ': left out ' + Object.keys(skipped).join(' and ') + '. Use layer effects, blends or clipBelow instead.')
  return made
}
const vector = (shape) => (name, props) => layer('shape', name, { shape, ...props })
const canvasApi = {
  canvas(o) {
    o = { ...o }
    if (o.size) { const [w, h] = String(o.size).split(/[x×]/).map(Number); o.width = w; o.height = h; delete o.size }
    if (o.width) W = o.width
    if (o.height) H = o.height
    if (o.background && o.background !== 'transparent') o.background = inkOf(o.background)
    Object.assign(out, o)
    return { width: W, height: H }
  },
  layer, svg, linear: gradient('Linear'), radial: gradient('Radial'), key: keyframe,
  rect: vector('box'), ellipse: vector('ellipse'), star: vector('star'), triangle: vector('triangle'), diamond: vector('diamond'), polygon: vector('polygon'),
  text: (name, text, props) => layer('text', name, { text: String(text), ...props }),
  path: (name, d, props) => layer('path', name, { d, ...props }),
  /** A smooth or straight line through points. */
  line: (name, points, props) => layer('path', name, { d: 'M' + points.map((p) => p[0] + ' ' + p[1]).join('L'), fill: false, outline: 4, ...props }),
  image: (name, source, props) => layer('image', name, { source, ...props }),
  adjust: (name, grade, props) => layer('adjust', name, { grade, ...props }),
  smart(name, o, make) {
    if (typeof o === 'function') { make = o; o = {} }
    const { width, height, background, ...props } = o, before = inside, size = [W, H]
    inside = []
    W = width || W; H = height || H
    try { make() } finally { const items = inside; inside = before; [W, H] = size; props.smart = { width: width || W, height: height || H, background, items } }
    return layer('smart', name, { w: props.smart.width, h: props.smart.height, ...props })
  },
  group(name, make) {
    named(name, 'a group')
    if (typeof make !== 'function') throw Error('Write group(' + JSON.stringify(name) + ', () => { … }) and make the layers inside it.')
    const path = [...groups.map((g) => g.name), name].join('/')
    counts[path] = (counts[path] || 0) + 1
    groups.push({ id: 'g-' + path.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 44) + '-' + counts[path], name })
    const list = inside || out.items || (out.items = []), from = list.length
    try { make() } finally { groups.pop() }
    return list.slice(from)
  },
  style: (o) => { out.style = o },
  artboard: (name, o) => row('artboards', { name, ...o }),
  marker: (name, at, color) => row('markers', { name, at, color: color ? inkOf(color) : undefined }),
  lane: (name, type, o) => row('lanes', { name: named(name, 'a lane'), type, ...o }),
  footage: (name, source, props) => layer('video', name, { source, ...props }),
  sound: (name, source, props) => layer('audio', name, { source, ...props }),
  motion: (name, motion, props) => layer('motion', name, { motion, ...props }),
  caption: (text, start, duration, props) => layer('caption', String(text).slice(0, 60) || 'Caption', { text, start, duration, ...props }),
  note: (name, text, props) => layer('note', name, { text, ...props }),
  tasks: (name, list, props) => layer('tasks', name, { ...(Array.isArray(list) ? { jobs: list } : { text: list }), ...props }),
  palette: (name, colors, props) => layer('palette', name, { colors, ...props }),
  link: (name, url, props) => layer('link', name, { url, ...props }),
  frame: (name, props) => layer('frame', name, props),
  connect: (from, to, props) => layer('path', 'Connection', { from: from.id || from.name || from, to: to.id || to.name || to, ...props }),
  /** animate({ 0: { opacity: 0 }, 1: { opacity: 1 } }) gives keys, in seconds from the start of the clip. */
  animate: (frames, ease) => Object.entries(frames).map(([at, v]) => { const { ease: e, ...values } = v; return keyframe(Number(at), values, e || ease) }).sort((a, b) => a.at - b.at),
}
const counts = {}
api.linear = canvasApi.linear; api.radial = canvasApi.radial; api.group = canvasApi.group
Object.assign(g, api, music ? songApi : canvasApi)
g.__finish = () => JSON.stringify({ tree: out, logs, knobs })
})(globalThis, KIND, SAVED, SEED)
`
