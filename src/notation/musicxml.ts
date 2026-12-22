import { type Project, type Track } from '../model'
import { meter, timing } from '../conductor'
import { programs } from '../media'
import { gmProgram } from '../studioPatches'
import { type Quality } from '../chords'
import { drumName } from '../rhythm'
import {
  type Timed,
  type Bar,
  type Signature,
  divisions,
  tick,
  trackNotes,
  bars,
  clefFor,
  spellPitch,
  keySignature,
  chordRoot,
  valueFor,
} from './events'
const xml = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
export const kinds: Partial<Record<Quality, string>> = {
  '': 'major',
  m: 'minor',
  '7': 'dominant',
  maj7: 'major-seventh',
  m7: 'minor-seventh',
  sus2: 'suspended-second',
  sus4: 'suspended-fourth',
  aug: 'augmented',
  dim: 'diminished',
  '5': 'power',
  '6': 'major-sixth',
  m6: 'minor-sixth',
  '9': 'dominant-ninth',
  maj9: 'major-ninth',
  m9: 'minor-ninth',
  dim7: 'diminished-seventh',
  m7b5: 'half-diminished',
  mMaj7: 'major-minor',
  '13': 'dominant-13th',
  m11: 'minor-11th',
}
function instrument(id: string, t: Track, drum?: number) {
  const program = t.instrument === 'audio' ? 1 : gmProgram(t.program ?? programs[t.instrument]) + 1
  return {
    name:
      '<score-instrument id="' +
      id +
      '"><instrument-name>' +
      xml(drum === undefined ? t.name : drumName(drum)) +
      '</instrument-name></score-instrument>',
    code:
      '<midi-instrument id="' +
      id +
      '">' +
      (drum === undefined
        ? '<midi-program>' + program + '</midi-program>'
        : '<midi-channel>10</midi-channel><midi-unpitched>' + (drum + 1) + '</midi-unpitched>') +
      '</midi-instrument>',
  }
}
function partId(n: number) {
  return 'P' + (n + 1)
}
function info(t: Track, n: number) {
  const id = partId(n)
  const instruments =
    t.instrument !== 'drums'
      ? [instrument(id + '-I1', t)]
      : [...new Set(trackNotes(t).map((q) => q.note.pitch))].map((v) => instrument(id + '-D' + v, t, v))
  return (
    '<score-part id="' +
    id +
    '"><part-name>' +
    xml(t.name) +
    '</part-name>' +
    instruments.map((i) => i.name).join('') +
    instruments.map((i) => i.code).join('') +
    '</score-part>'
  )
}
function typeFor(length: number) {
  const value = valueFor(length)
  if (!value) return ''
  return (
    '<type>' +
    value.type +
    '</type>' +
    (value.dotted ? '<dot/>' : '') +
    (value.triplet
      ? '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>'
      : '')
  )
}
function rest(length: number, voice: number, full = false) {
  return (
    '<note><rest' +
    (full ? ' measure="yes"' : '') +
    '/><duration>' +
    length +
    '</duration><voice>' +
    voice +
    '</voice>' +
    (full ? '' : typeFor(length)) +
    '</note>'
  )
}
// Distinct note lengths at the same position need separate voices, not a
// chord consuming the longest duration. Pack non-overlapping ranges together.
function voices(bar: Bar) {
  const groups = new Map<string, Timed>()
  for (const q of bar.notes) {
    const at = Math.max(q.start, bar.start),
      length = Math.min(q.end, bar.end) - at
    if (length <= 0) continue
    const key = at + '_' + length
    const g = groups.get(key) || { at, length, notes: [] }
    g.notes.push(q)
    groups.set(key, g)
  }
  const out: Timed[][] = []
  for (const event of [...groups.values()].sort((a, b) => a.at - b.at || b.length - a.length)) {
    const voice = out.find((list) => {
      const end = list.at(-1)!
      return end.at + end.length <= event.at
    })
    if (voice) voice.push(event)
    else out.push([event])
    if (out.length > 256) throw Error('This part has too many simultaneous voices for notation.')
  }
  return out
}
function emitNotes(bar: Bar, sig: Signature, part: string, drums: boolean) {
  const list = voices(bar)
  const length = bar.end - bar.start
  if (!list.length) return rest(length, 1, true)
  let out = ''
  for (const [k, events] of list.entries()) {
    const voice = k + 1
    let cursor = bar.start
    if (k) out += '<backup><duration>' + length + '</duration></backup>'
    for (const { at, length, notes } of events) {
      if (at > cursor) out += rest(at - cursor, voice)
      for (const [j, { note, start, end }] of notes.entries()) {
        const { step, alter, octave } = spellPitch(note.pitch, sig)
        const links = [...(start < at ? ['stop'] : []), ...(end > at + length ? ['start'] : [])]
        out += '<note dynamics="' + ((note.velocity * 12700) / 90).toFixed(4) + '">' + (j ? '<chord/>' : '')
        out += drums
          ? '<unpitched><display-step>' +
            step +
            '</display-step><display-octave>' +
            octave +
            '</display-octave></unpitched>'
          : '<pitch><step>' +
            step +
            '</step>' +
            (alter ? '<alter>' + alter + '</alter>' : '') +
            '<octave>' +
            octave +
            '</octave></pitch>'
        out += '<duration>' + length + '</duration>' + links.map((t) => '<tie type="' + t + '"/>').join('')
        if (drums) out += '<instrument id="' + part + '-D' + note.pitch + '"/>'
        out += '<voice>' + voice + '</voice>' + typeFor(length)
        if (links.length)
          out += '<notations>' + links.map((t) => '<tied type="' + t + '"/>').join('') + '</notations>'
        out += '</note>'
      }
      cursor = at + length
    }
    if (cursor < bar.end) out += rest(bar.end - cursor, voice)
  }
  return out
}
function directions(p: Project, end: number) {
  const result = new Map<number, string>()
  const grid = meter(p),
    clock = timing(p)
  function place(beat: number, fn: (offset: string) => string) {
    const i = grid.bar(beat)
    const offset = tick(beat) - tick(grid.start(i))
    result.set(i, (result.get(i) || '') + fn(offset ? '<offset>' + offset + '</offset>' : ''))
  }
  for (const b of [0, ...clock.samples(0, end, 0.25, 8192)]) {
    const rate = Number(clock.tempo(b).toFixed(4))
    const visible = !b || p.tempos?.some((v) => v.beat === b)
    place(
      b,
      (o) =>
        '<direction placement="above"><direction-type>' +
        (visible
          ? '<metronome><beat-unit>quarter</beat-unit><per-minute>' + rate + '</per-minute></metronome>'
          : '<words/>') +
        '</direction-type>' +
        o +
        '<sound tempo="' +
        rate +
        '"/></direction>',
    )
  }
  for (const m of p.markers || [])
    place(
      m.beat,
      (o) =>
        '<direction placement="above"><direction-type><rehearsal>' +
        xml(m.name) +
        '</rehearsal></direction-type>' +
        o +
        '</direction>',
    )
  for (const ch of p.chords || []) {
    const note = (n: number, type: string) => {
      const { step, alter } = chordRoot(n, p.key)
      return (
        '<' +
        type +
        '><' +
        type +
        '-step>' +
        step +
        '</' +
        type +
        '-step>' +
        (alter ? '<' + type + '-alter>' + alter + '</' + type + '-alter>' : '') +
        '</' +
        type +
        '>'
      )
    }
    const bass = ch.bass !== undefined ? note(ch.bass, 'bass') : ''
    place(
      ch.beat,
      (o) =>
        '<harmony>' +
        note(ch.root, 'root') +
        '<kind text="' +
        xml(ch.quality) +
        '">' +
        (kinds[ch.quality] || 'other') +
        '</kind>' +
        bass +
        o +
        '</harmony>',
    )
    // Harmony does not have a duration field. Leave chord symbols in place
    // until the next symbol or the end of the part.
  }
  return result
}
export function writeMusicXML(p: Project, track?: Track) {
  const tracks = (track ? [track] : p.tracks).filter(
    (t) => t.instrument !== 'audio' && t.clips.some((c) => !c.muted && !c.audio && c.notes.length),
  )
  if (!tracks.length) throw Error('Choose an unmuted MIDI part with notes first.')
  const grid = meter(p),
    key = keySignature(p.key)
  const end = tracks.reduce(
    (last, t) => t.clips.reduce((q, c) => (c.muted || c.audio ? q : Math.max(q, c.start + c.duration)), last),
    0,
  )
  const count = Math.max(1, Math.ceil(grid.barsAt(end) - 1e-7))
  if (count > 8192 || count * tracks.length > 65536)
    throw Error('Split this score into smaller movements before exporting.')
  const signs = directions(p, end)
  let out =
    '<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="4.0"><work><work-title>' +
    xml(p.name) +
    '</work-title></work>'
  out +=
    '<identification><encoding><software>Forma Music</software></encoding></identification><part-list>' +
    tracks.map(info).join('') +
    '</part-list>\n'
  for (const [k, t] of tracks.entries()) {
    const name = partId(k)
    const drum = t.instrument === 'drums'
    const notes = trackNotes(t),
      bass = clefFor(notes.map((q) => q.note)) === 'Bass'
    const sign = drum ? 'percussion' : bass ? 'F' : 'G'
    let last = ''
    out += '<part id="' + name + '">\n'
    for (const b of bars(p, notes, 0, count)) {
      const sig = b.beats + '/' + b.unit
      const implicit = b.end - b.start !== tick((4 * b.beats) / b.unit)
      out += '<measure number="' + (b.index + 1) + '"' + (implicit ? ' implicit="yes"' : '') + '>'
      if (last !== sig) {
        out += '<attributes>'
        if (!last)
          out +=
            '<divisions>' +
            divisions +
            '</divisions><key><fifths>' +
            key.fifths +
            '</fifths><mode>' +
            (key.min ? 'minor' : 'major') +
            '</mode></key>'
        out += '<time><beats>' + b.beats + '</beats><beat-type>' + b.unit + '</beat-type></time>'
        if (!last)
          out += '<clef><sign>' + sign + '</sign><line>' + (drum ? 3 : bass ? 4 : 2) + '</line></clef>'
        out += '</attributes>'
        last = sig
      }
      if (!k) out += signs.get(b.index) || ''
      out += emitNotes(b, key, name, drum) + '</measure>\n'
      if (out.length > 32000000) throw Error('Export a smaller range or choose MIDI for this piece.')
    }
    out += '</part>\n'
  }
  return out + '</score-partwise>'
}
