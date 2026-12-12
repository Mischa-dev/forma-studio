import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { blank, nano, docSchema } from '../src/suite/model'
import { words, wordTimes, cuePoint, activeWord, relativeTimes } from '../src/suite/karaoke'
import { captions, caption, stamp, exportText, subtitles, parseTime } from '../src/video/timedText'
import { activity, alignPCM } from '../src/video/alignment'
import { trim, frame, end, split } from '../src/video/timeline'
import {
  tapList,
  perform,
  splitCaption,
  joinCaption,
  distribute,
  addCues,
  applyCaptionStyle,
  captionStyle,
} from '../src/video/cues'
const doc = blank('video', 1280, 720),
  track = doc.lanes[0].id
const a = caption(doc, track, 'Change the light', 0, 2.5)
const b = caption(doc, track, 'In the evening', 3, 3)
test('LRC, VTT and SRT round trips include line gaps and keep enhanced word times in LRC and VTT', () => {
  const cues = perform([a, b], [0, 0.625, 1, 3, 3.75, 4.25], 'Words', 5, 24)
  const text = exportText(cues, 'TXT')
  assert.equal(text, 'Change the light\nIn the evening\n')
  for (const ext of ['LRC', 'VTT', 'SRT'] as const) {
    const value = exportText(cues, ext)
    const read = captions(value, doc, track)
    assert.deepEqual(
      read.map((i) => [i.start, i.duration, i.text]),
      cues.map((i) => [i.start, i.duration, i.text]),
    )
    if (ext !== 'SRT')
      for (const [n, i] of read.entries()) {
        assert.ok(i.lyrics?.times)
        assert.ok(wordTimes(i).every((t, k) => Math.abs(t - wordTimes(cues[n])[k]) < 0.0005))
      }
  }
  const vtt =
    'WEBVTT\r\n\r\nNOTE caption\r\nnope\r\n\r\ns1\r\n00:04.550 --> 00:05.690 align:right\r\n<v Jane>We &amp; <i>you</i></v>\r\n\r\n00:00.01 --> 10:90\r\nBad'
  assert.deepEqual(
    captions(vtt, doc, track, 2).map((c) => [c.text, c.start, c.duration]),
    [['We & you', 6.55, 1.14]],
  )
  assert.equal(stamp(3666.97, 'LRC'), '61:06.970')
  assert.equal(parseTime('01:01:06,970'), 3666.97)
})
test('Enhanced lyrics repeat when stamped more than once, and use offset metadata', () => {
  const input =
    '[ar:Any]\n[offset:+20]\n[00:04.5][00:08.5]Lines\n[00:11.000]\n[00:12.000]After silence\n[00:14.5]'
  const rows = captions(input, doc, track)
  assert.deepEqual(
    rows.map((i) => [i.start, i.duration]),
    [
      [4.52, 4],
      [8.52, 2.5],
      [12.02, 2.5],
    ],
  )
  assert.equal(rows[1].text, 'Lines')
})
test('Tapping, splitting and joining a line preserve absolute word starts. Timeline trims retain highlight phase.', () => {
  assert.equal(tapList([a, b], 'Words').length, 6)
  assert.equal(tapList([a, b], 'Lines').length, 2)
  const [cue] = perform([a], [0.5, 1.25, 2], 'Words', 3, 24)
  const [first, last] = splitCaption(cue, 7, 1.25, 24)
  assert.equal(first.text, 'Change')
  assert.equal(last.text, 'the light')
  assert.equal(first.start, 0.5)
  const join = joinCaption(first, last)
  assert.equal(join.text, cue.text)
  assert.deepEqual(wordTimes(join), wordTimes(cue))
  const right = trim(cue, 1.5, 3, 24)
  assert.equal(cuePoint(right, 2), cuePoint(cue, 2))
  assert.equal(activeWord(relativeTimes(right), cuePoint(right, 2.1)).index, 2)
  assert.throws(() => perform([a], [0, 0.01, 1], 'Words', 3, 24))
  assert.throws(() => perform([a], [0, 1], 'Words', 3, 24))
  assert.equal(words('hello  a-b 日本語。').length, 5)
})
test('Activity-only line alignment follows gaps even with unequal pauses and short clicks', () => {
  const rate = 16000
  const signal = Float32Array.from({ length: rate * 7 }, (_, j) => {
    const t = j / rate,
      on = (t >= 0.5 && t < 1.5) || (t >= 2.84 && t < 3.84) || (t >= 4.54 && t < 5.54)
    return (on ? 0.26 : 0.0005) * Math.sin(2 * Math.PI * 210 * t)
  })
  signal[32] = 0.35
  const spans = activity(signal, rate)
  assert.equal(spans.length, 3)
  const lines = ['first bar', 'second bar', 'last bar']
  const sections = alignPCM(
    signal,
    rate,
    lines.map(() => [1, 1]),
  )
  const clips = distribute(doc, track, lines, 1, 8, 'Pauses', 4, sections)
  assert.deepEqual(
    clips.map((c) => c.start),
    [1.5, frame(3.84, doc.fps), frame(5.54, doc.fps)],
  )
  assert.ok(clips.every((c) => c.lyrics?.times?.[1] && Math.abs(c.lyrics.times[1] - 0.5) < 0.03))
  assert.deepEqual(activity(new Float32Array(64000), rate), [])
})
test('Caption tracks are independently mutable. Locked lines survive bulk replace and muted tracks do not export.', () => {
  const { doc: d, target } = addCues(doc, [a, b], undefined, 'English')
  assert.equal(target.name, 'English')
  assert.equal(subtitles(d), exportText([a, b], 'SRT'))
  const hidden = { ...d, lanes: d.lanes.map((i) => (i === target ? { ...i, mute: true } : i)) }
  assert.equal(subtitles(hidden), '')
  const lock = { ...d, items: d.items.map((i) => ({ ...i, locked: true })) }
  assert.throws(() => addCues(lock, [a], target, '', true))
  const [line] = perform([a], [0, 0.25, 1.5], 'Words', 2, 24)
  const styled = applyCaptionStyle(line, captionStyle(d, 'Ballad'))
  assert.equal(styled.lyrics?.mode, 'Sweep')
  assert.deepEqual(styled.lyrics?.times, line.lyrics?.times)
  docSchema.parse({ ...d, items: [styled, b] })
})
