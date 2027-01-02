import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { blank, docSchema, item, nano, type Doc } from '../src/suite/model'
import { wordTimes, activeWord, syncText } from '../src/suite/karaoke'
import { addCues, splitCaption, joinCaption } from '../src/video/cues'
import { caption, end, trim } from '../src/video/timeline'
import { align, letters, outputs, placeLines, unsure, type Hearing } from '../src/lyrics/align'
import { hasRepeats, lyricLines, makeLines, moveWord, pinsOf, placeKey, rewordLine, setLine, voiceEnds, wordsOf } from '../src/lyrics/timing'
import { filmIn, filmStyles, filmTitle, followTiming, makeFilm, pages, rewordFilm, stackWords, withoutFilm, type Measure } from '../src/lyrics/film'

// A made-up hearing: each letter is clear at its moment, and everything else is silence.
function hear(words: [string, number][], seconds: number, each = 0.06): Hearing {
  const frames = Math.round(seconds * 50)
  const scores = new Float32Array(frames * outputs).fill(-9)
  for (let f = 0; f < frames; f++) scores[f * outputs] = -0.01
  for (const [word, at] of words)
    letters(word).forEach((id, k) => {
      const f = Math.round((at + k * each) * 50)
      scores[f * outputs] = -6
      scores[f * outputs + id] = -0.05
    })
  return { scores, frames }
}
const near = (a: number, b: number, by = 0.045) => assert.ok(Math.abs(a - b) <= by, a + ' should be near ' + b)
const measure: Measure = (text) => ({ width: text.length * 0.5, rise: 0.8, fall: 0.2 })

test('Words are found where they are sung, across pauses and repeats', () => {
  const sung: [string, number][] = [
    ['Take', 1],
    ['it', 1.5],
    ['slow,', 2],
    ['take', 6],
    ['it', 6.4],
    ['slow', 9.5],
  ]
  const h = hear(sung, 12)
  const found = align(
    h,
    sung.map((w) => w[0]),
  )
  found.forEach((w, k) => near(w.start, sung[k][1]))
  assert.ok(found.every((w, k) => w.end > w.start && (!k || w.start >= found[k - 1].start)))
  assert.deepEqual(unsure(h, [['Take', 'it', 'slow,'], ['take', 'it', 'slow']], found), [false, false])
})
test('A word put by hand stays, and the others are fitted around it', () => {
  // The same word twice, and only the second is in the lyrics.
  const h = hear([['hey', 1], ['hey', 5], ['you', 7]], 9)
  const free = align(h, ['hey', 'you'])
  const held = align(h, ['hey', 'you'], [{ word: 0, at: 5 }])
  assert.equal(held[0].start, 5)
  near(held[1].start, 7)
  assert.ok(free[0].start < 5.1)
  const both = align(h, ['hey', 'you'], [
    { word: 0, at: 4.8 },
    { word: 1, at: 6.6 },
  ])
  assert.deepEqual(both.map((w) => w.start), [4.8, 6.6])
})
test('Lines the sound does not fit are pointed out', () => {
  const h = hear([['summer', 1], ['rain', 2]], 8)
  const lines = [['summer', 'rain'], ['completely', 'different']]
  const found = align(h, lines.flat())
  const flags = unsure(h, lines, found)
  assert.equal(flags[1], true)
  assert.ok(found.every((w) => Number.isFinite(w.start) && w.start >= 0 && w.end <= 8.001))
})
test('More words than sound still get an order, and silence is no problem', () => {
  const h = hear([], 0.4)
  const found = align(h, Array.from({ length: 30 }, () => 'overflowing'))
  assert.equal(found.length, 30)
  assert.ok(found.every((w, k) => !k || w.start >= found[k - 1].start))
  assert.deepEqual(align(hear([], 2), []), [])
})
test('Accents, numbers and signs become letters that can be heard', () => {
  const same = (a: string, b: string) => assert.deepEqual(letters(a), letters(b))
  same('déjà', 'deja')
  same('don’t!', "don't")
  same('99', 'ninetynine')
  same('1985', 'nineteeneightyfive')
  same('2005', 'twothousandfive')
  same('100', 'onehundred')
  same('&', 'and')
  assert.deepEqual(letters('♪'), [])
  for (const n of [0, 7, 10, 20, 101, 999, 1000, 1900, 1901, 2000, 2024, 9999, 12345]) {
    const ids = letters(String(n))
    assert.ok(ids.length > 2 && ids.every((k) => k > 4 && k < outputs), String(n))
  }
})
test('Section names, timecodes and blank lines are not lyrics', () => {
  assert.deepEqual(
    lyricLines('[Verse 1]\nHello there\n\nChorus:\n[00:12.50]Sing it\n(Bridge)\nBridge over water\n♪\n(ooh)'),
    ['Hello there', 'Sing it', 'Bridge over water', '(ooh)'],
  )
})

function timed(vertical = false): { d: Doc; track: string } {
  const d = blank('video', vertical ? 1080 : 1920, vertical ? 1920 : 1080)
  const id = nano()
  d.sources.push({ id, mime: 'audio/wav', name: 'Song.wav', bytes: 10, width: 0, height: 0, duration: 60, hasAudio: true })
  d.items.push(item('audio', 'Song', { lane: d.lanes.at(-1)!.id, duration: 60, source: id }))
  const lines = ['Streetlights hum in the summer rain', 'You left your coat', 'So take the long way', 'Folded small in a picture frame', 'So take the long way', 'One']
  const at = [5, 9, 12, 16, 30, 34]
  const made = lines.map((text, k) => {
    const n = wordsOf(text).length
    return setLine(caption(d, 'x', text, at[k], 2), Array.from({ length: n }, (_, j) => at[k] + j * 0.4), at[k] + n * 0.4 + 0.3, d.fps)
  })
  const { doc, target } = addCues(d, made, undefined, 'Lyric timing')
  return { d: doc, track: target.id }
}
test('Every look makes ordinary clips that hold each word at its time', () => {
  for (const vertical of [false, true])
    for (const over of [false, true])
      for (const style of filmStyles) {
        const { d, track } = timed(vertical)
        const film = makeFilm(d, track, style, { title: 'Long Way Round', length: 60, over }, measure)
        assert.equal(docSchema.safeParse(film).error, undefined)
        assert.equal(filmIn(film), style)
        assert.equal(film.lanes.find((l) => l.id === track)!.mute, true)
        const made = film.items.filter((i) => !d.items.includes(i))
        assert.ok(made.every((i) => i.start >= 0 && end(i) <= 60.001), style)
        const lines = d.items.filter((i) => i.lane === track)
        for (const line of lines) {
          const mine = made.filter((i) => i.group === line.id)
          if (style === 'Poster') {
            const parts = mine.filter((i) => i.type === 'text' && i.font === 'Anton').sort((a, b) => a.start - b.start)
            wordTimes(line).forEach((t, k) => near(parts[k].start, t, 0.06))
          } else {
            const cue = mine.find((i) => i.type === 'caption')!
            wordTimes(cue).forEach((t, k) => near(t, wordTimes(line)[k], 0.002))
            near(cue.start + cue.duration * cue.lyrics!.done!, end(line), 0.002)
          }
        }
        // Making another film replaces this one, and nothing else.
        const again = makeFilm(film, track, 'Poster', { title: 'Two', length: 60 }, measure)
        assert.equal(again.lanes.filter((l) => l.name.includes(' · ')).every((l) => l.name.startsWith('Poster')), true)
        assert.deepEqual(withoutFilm(film).items, d.items)
      }
})
test('Words that are moved take the film along and leave its look alone', () => {
  for (const style of filmStyles) {
    const { d, track } = timed()
    let film = makeFilm(d, track, style, { title: 'Song', length: 60 }, measure)
    film = { ...film, items: film.items.map((i) => (i.group ? { ...i, color: '#123456' } : i)) }
    const before = film.items.filter((i) => i.lane === track)
    const moved = moveWord(before, 1, 2, 10.3, d.fps)
    near(wordTimes(moved)[2], 10.17, 0.02)
    const after = before.map((i, k) => (k === 1 ? moved : i))
    const next = followTiming({ ...film, items: film.items.map((i) => (i.id === moved.id ? moved : i)) }, before, after)
    assert.equal(docSchema.safeParse(next).error, undefined)
    const mine = next.items.filter((i) => i.group === moved.id && i.lane !== track)
    assert.ok(mine.length && mine.every((i) => i.color === '#123456'))
    if (style === 'Poster') {
      const word = mine.filter((i) => i.font === 'Anton').sort((a, b) => a.start - b.start)[2]
      near(word.start, wordTimes(moved)[2], 0.06)
    } else near(wordTimes(mine.find((i) => i.type === 'caption')!)[2], wordTimes(moved)[2], 0.01)
    // The other lines did not move.
    const other = (doc: Doc) => doc.items.filter((i) => i.group === before[4].id).map((i) => [i.start, i.duration])
    other(next).flat().forEach((v, k) => near(v, other(film).flat()[k], 0.002))
  }
})
test('Words keep their order when dragged, and pins count through the song', () => {
  const { d, track } = timed()
  const list = d.items.filter((i) => i.lane === track)
  const far = wordTimes(moveWord(list, 0, 2, 50, d.fps))
  assert.ok(far[2] < far[3])
  const early = moveWord(list, 1, 0, 0, d.fps)
  assert.ok(early.start > list[0].start)
  const first = moveWord(list, 0, 0, 4.2, d.fps)
  near(first.start, 4.2, 0.04)
  near(wordTimes(first)[1], wordTimes(list[0])[1], 0.001)
  const pins = pinsOf(list, new Set([list[1].id + ':1']))
  assert.equal(pins.length, 1)
  assert.equal(pins[0].word, 7)
})
test('A held note keeps its line on screen until the voice stops', () => {
  const voice = new Float32Array(16000 * 6)
  for (let k = 16000; k < 16000 * 4; k++) voice[k] = Math.sin(k / 9) * 0.4
  const ends = voiceEnds(voice)
  near(ends(1.5, 6), 4, 0.05)
  assert.equal(ends(1.5, 3), 3)
  near(ends(5, 6), 5, 0.01)
  const d = blank('video')
  const [line] = makeLines(d, 'x', ['Hold on'], [{ start: 1, end: 1.3, fit: 1 }, { start: 1.6, end: 1.9, fit: 1 }], ends)
  near(end(line), 4, 0.06)
  near(wordTimes(line)[1], 1.6, 0.001)
})
test('The finished moment of a line survives trimming and is dropped when words change', () => {
  const d = blank('video')
  const cue = { ...caption(d, 'x', 'one two', 0, 10), lyrics: { mode: 'Sweep' as const, color: '#ffffff', times: [0, 0.2], done: 0.4 } }
  assert.equal(activeWord([0, 0.2], 0.3, 0.4).progress.toFixed(3), '0.500')
  assert.equal(activeWord([0, 0.2], 0.9, 0.4).progress, 1)
  assert.equal(activeWord([0, 0.2], 0.6).progress.toFixed(3), '0.500')
  assert.equal(trim(cue, 0, 5, 30).lyrics!.done, 0.4)
  assert.equal(syncText(cue, 'one two three').lyrics!.done, undefined)
  for (const part of splitCaption(cue, 3, 20, 30)) assert.equal(part.lyrics!.done, undefined)
  assert.equal(joinCaption(cue, { ...cue, id: nano(), start: 10 }).lyrics!.done, undefined)
})
test('Posters fill the frame without leaving it, and pages never strand a line', () => {
  for (const list of [['ONE'], ['SO', 'TAKE', 'THE', 'LONG', 'WAY'], Array.from({ length: 20 }, () => 'WORDS')]) {
    const spots = stackWords(list, {}, measure, 1700, 800)
    assert.equal(spots.length, list.length)
    for (const s of spots) {
      assert.ok(Math.abs(s.x) + s.width / 2 <= 851, 'inside the width')
      assert.ok(s.base <= 401 && s.base - s.size * 0.8 >= -401, 'inside the height')
    }
  }
  const { d, track } = timed()
  const lines = Array.from({ length: 9 }, (_, k) => ({ ...d.items.find((i) => i.lane === track)!, start: k * 3, duration: 2.5 }))
  assert.deepEqual(pages(lines).map((p) => p.length), [4, 3, 2])
})

test('Word times put out of order never move one of the words somewhere else', () => {
  const h = hear([['one', 1], ['two', 3], ['six', 5]], 8)
  const rows = align(h, ['one', 'two', 'six'], [{ word: 0, at: 5 }, { word: 1, at: 3 }, { word: 2, at: 4 }])
  assert.equal(rows[0].start, 5)
  assert.ok(rows[1].start >= 5 && rows[2].start >= rows[1].start)
})
test('Section names go, sung words stay', () => {
  assert.deepEqual(
    lyricLines('Chorus x2\n[Chorus] take me home\nSlow down (x2)\n\nHook\nLine and sinker\nHook\nSolo\n\n(Bridge)\nVerse 2:\nover'),
    ['take me home', 'Slow down', 'Line and sinker', 'Hook', 'Solo', 'over'],
  )
  assert.ok(hasRepeats('Chorus x2') && hasRepeats('slow (2x)') && !hasRepeats('x marks the spot\nme and my ex'))
})
const song = (texts: string[]) => {
  const d = blank('video')
  const lines = texts.map((text, k) => setLine(caption(d, 'x', text, k * 4 + 3, 2), wordsOf(text).map((_, n) => k * 4 + 3 + n * 0.5), k * 4 + 5.6, 30))
  const { doc } = addCues(d, lines, undefined, 'Lyric timing')
  const track = doc.lanes.find((l) => l.name === 'Lyric timing')!.id
  return { doc, track, lines: doc.items.filter((i) => i.lane === track).sort((a, b) => a.start - b.start) }
}
const about = { title: 'Long Way', length: 14 }
test('Added and removed words leave the times of the others alone', () => {
  const { lines } = song(['paper boats on water'])
  const more = rewordLine(lines[0], 'paper boats on silver water', 30)
  assert.deepEqual(wordTimes(more).map((t) => +t.toFixed(2)), [3, 3.5, 4, 4.25, 4.5])
  const less = rewordLine(more, 'paper boats on water', 30)
  assert.deepEqual(wordTimes(less).map((t) => +t.toFixed(2)), [3, 3.5, 4, 4.5])
  const first = wordTimes(rewordLine(lines[0], 'two paper boats on water now', 30))
  assert.ok(first.every((t, k) => !k || t > first[k - 1]) && Math.abs(first[1] - 3) < 0.01)
})
test('Correcting a word in a Poster keeps what was changed by hand', () => {
  const { doc, track, lines } = song(['paper boats on water', 'carry every word'])
  const made = makeFilm(doc, track, 'Poster', about, measure)
  const mine = made.items.filter((i) => i.group === lines[0].id && i.type === 'text' && i.rotation !== undefined)
  const edited = { ...made, items: made.items.map((i) => (i.text === 'BOATS' ? { ...i, color: '#00ff00', x: 77 } : i)) }
  const fixed = rewordLine(lines[0], 'paper goats on water', 30)
  const next = rewordFilm({ ...edited, items: edited.items.map((i) => (i.id === fixed.id ? fixed : i)) }, lines[0], fixed, about, measure)
  const goat = next.items.find((i) => i.text === 'GOATS')!
  assert.equal(goat.color, '#00ff00')
  assert.equal(goat.x, 77)
  assert.equal(goat.id, edited.items.find((i) => i.text === 'BOATS')!.id)
  assert.ok(mine.length && next.items.length === edited.items.length && !next.items.some((i) => i.text === 'BOATS'))
  const longer = rewordLine(lines[0], 'paper boats on silver water', 30)
  const grown = rewordFilm({ ...edited, items: edited.items.map((i) => (i.id === longer.id ? longer : i)) }, lines[0], longer, about, measure)
  assert.equal(grown.items.find((i) => i.text === 'BOATS')!.color, '#00ff00')
  assert.ok(grown.items.some((i) => i.text === 'SILVER'))
  docSchema.parse(grown)
})
test('The song name survives a style in capitals', () => {
  const { doc, track } = song(['paper boats on water'])
  for (const style of filmStyles) {
    const made = makeFilm(doc, track, style, about, measure)
    assert.equal(filmTitle(made), 'Long Way')
  }
  const made = makeFilm(doc, track, 'Poster', about, measure)
  assert.equal(filmTitle({ ...made, items: made.items.map((i) => (i.name.startsWith('Song name') ? { ...i, text: 'OTHER' } : i)) }), 'OTHER')
})
test('The end of a line moves, and its last word can go past it', () => {
  const { lines } = song(['paper boats on water', 'carry every word'])
  assert.ok(Math.abs(end(moveWord(lines, 0, 4, 6.5, 30)) - 6.5) < 0.04)
  const late = moveWord(lines, 0, 3, 6, 30)
  near(wordTimes(late)[3], 6)
  assert.ok(end(late) > 6.05 && end(late) <= lines[1].start)
  assert.ok(end(moveWord(lines, 0, 4, 20, 30)) <= lines[1].start + 1e-6)
})

test('A line end set by hand stays when the words are fitted again', () => {
  const { doc, track, lines } = song(['paper boats', 'carry every word'])
  const moved = [moveWord(lines, 0, 2, 4.6, 30), lines[1]]
  const fixed = new Set([placeKey(moved[0], 2)])
  const heard = moved.flatMap((l) => wordTimes(l).map((start) => ({ start, end: start + 0.2, fit: 1 })))
  const fit = (held?: Set<string>) => makeLines(doc, track, moved.map((l) => l.text!), heard, () => 5.9, moved, held)
  near(end(fit(fixed)[0]), 4.6)
  near(end(fit()[0]), 5.9)
})
test('A last word never lands far into the outro', () => {
  const h = hear([['take', 1], ['it', 1.6], ['slow', 50]], 60)
  const free = align(h, ['take', 'it', 'slow'])
  assert.ok(free[2].start > 45)
  const rows = placeLines(h, [['take', 'it', 'slow']])
  assert.ok(rows[2].start < 11, String(rows[2].start))
  near(rows[1].start, 1.6)
})
test('A first word that stands alone is pointed out', () => {
  const h = hear([['every', 1], ['window', 4], ['burning', 4.6]], 8)
  const lines = [['every', 'window', 'burning']]
  assert.deepEqual(unsure(h, lines, align(h, lines[0])), [true])
})
