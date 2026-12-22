import type { Project, Track } from '../model'
import { meter, timing } from '../conductor'
import { errorText } from '../explain'
import { trackNotes } from '../orbit/notes'
import type { Mark } from './feed'
import { helper } from './helper'
import { hosted } from './schema'
import { bendEvents, songMarks } from './score'
import { askForSound, mostFrames, noteOff, noteOn, readSound, type MidiEvent } from './wire'

// Exports, bounces and frozen tracks need the whole part at once, as fast as
// the plugin can make it. A second copy plays it, so the open one isn't touched.

type Job = { rate: number; length: number; from: number; to?: number; signal?: AbortSignal }

export function partFor(project: Project, t: Track, { rate, from, to = Infinity }: Job) {
  const map = timing(project)
  const { beats, unit } = meter(project).at(from) as { beats: number; unit?: number }
  const marks = songMarks(map, from, 0, to, rate, { beats, unit: unit ?? project.beatUnit ?? 4 })
  const events: MidiEvent[] = bendEvents(t.curves?.bend, map, from, 0, to, rate)
  for (const n of trackNotes(t, map, rate, from, to))
    events.push(
      { at: n.at, bytes: noteOn(n.pitch, n.velocity) },
      { at: n.at + n.gate, bytes: noteOff(n.pitch) },
    )
  // At the same moment, notes end before others begin.
  const rank = (e: MidiEvent) => (e.bytes[0] === 0x90 ? 1 : 0)
  return { marks, events: events.sort((a, b) => a.at - b.at || rank(a) - rank(b)) }
}

async function print(project: Project, t: Track, job: Job, onProgress: (done: number) => void) {
  const { rate, length, signal } = job
  const plugin = hosted(t)!
  const { port, token } = await helper.open(plugin.id)
  signal?.throwIfAborted()
  const { marks, events } = partFor(project, t, job)
  const left = new Float32Array(length),
    right = new Float32Array(length)
  const socket = new WebSocket('ws://127.0.0.1:' + port + '/' + token)
  socket.binaryType = 'arraybuffer'
  const stop = () => socket.close()
  signal?.addEventListener('abort', stop)
  try {
    await new Promise<void>((done, fail) => {
      let latency = 0,
        asked = 0,
        heard = 0,
        serial = 0,
        next = 0,
        mark: Mark = marks[0],
        ahead = 0
      const total = () => length + latency
      const ask = () => {
        const frames = Math.min(mostFrames, total() - asked),
          first = next
        while (ahead + 1 < marks.length && marks[ahead + 1].at <= asked) mark = marks[++ahead]
        while (next < events.length && events[next].at < asked + frames) next++
        socket.send(
          askForSound({
            ...mark,
            beat: mark.beat + (((asked - mark.at) / rate) * mark.bpm) / 60,
            serial: ++serial,
            frames,
            events: events.slice(first, next).map((e) => ({ ...e, at: e.at - asked })),
          }),
        )
        asked += frames
      }
      socket.onopen = () =>
        socket.send(JSON.stringify({ type: 'start', rate, offline: true, settings: plugin.settings ?? '' }))
      socket.onclose = () => fail(Error('stopped'))
      socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
        if (typeof data === 'string') {
          const m = JSON.parse(data) as { type: string; latency?: number; reason?: string }
          if (m.type === 'failed') fail(Error(m.reason || 'It couldn’t be opened.'))
          if (m.type !== 'ready') return
          latency = m.latency ?? 0
          for (let i = 0; i < 4 && asked < total(); i++) ask()
          return
        }
        const sound = readSound(data)
        if (!sound) return
        // What the plugin plays late is moved back into place.
        const skip = Math.max(0, latency - heard),
          to = Math.max(0, heard - latency)
        if (skip < sound.left.length) {
          left.set(sound.left.subarray(skip), to)
          right.set(sound.right.subarray(skip), to)
        }
        heard += sound.left.length
        onProgress(heard / total())
        if (heard >= total()) done()
        else if (asked < total()) ask()
      }
    })
  } finally {
    signal?.removeEventListener('abort', stop)
    socket.onclose = null
    socket.close()
  }
  signal?.throwIfAborted()
  const buffer = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: rate })
  buffer.copyToChannel(left, 0)
  buffer.copyToChannel(right, 1)
  return buffer
}

// Exporting stems renders the song once for each. Keep what was just printed.
type Kept = { project: Project; track: Track; job: string; buffer: AudioBuffer }
let kept: Kept[] = [],
  forget = 0
const keptLimit = 512 * 1024 * 1024
const weigh = (list: Kept[]) => list.reduce((sum, k) => sum + k.buffer.length * 8, 0)
const same = (k: Kept, project: Project, t: Track, job: string) =>
  k.job === job &&
  k.track.id === t.id &&
  k.track.clips === t.clips &&
  k.track.plugin === t.plugin &&
  k.track.midiFx === t.midiFx &&
  k.track.curves?.bend === t.curves?.bend &&
  timing(k.project) === timing(project)

/** Every plugin track that will be heard, as recordings ready to mix. */
export async function printPlugins(
  project: Project,
  { rate, length, from, to, signal }: Job,
  onProgress: (done: number) => void = () => {},
) {
  const solo = project.tracks.some((t) => t.solo)
  const used = project.tracks.filter(
    (t) => hosted(t) && !t.mute && (!solo || t.solo) && t.clips.some((c) => !c.muted && c.notes.length),
  )
  const prints = new Map<string, AudioBuffer>()
  if (!used.length) return prints
  if (helper.get().status !== 'ready' || used.some((t) => !helper.has(t.plugin!.id))) {
    const gone = used.find((t) => helper.get().status !== 'ready' || !helper.has(t.plugin!.id))!
    throw Error(
      gone.name +
        ' uses the plugin ' +
        gone.plugin!.name +
        (helper.get().status === 'ready'
          ? ', which isn’t on this computer. Mute the track to export without it.'
          : '. Open Forma Plugins and connect it first, or mute the track to export without it.'),
    )
  }
  const job = [rate, length, from, to].join()
  let done = 0
  // One after another. Some plugins already use every core by themselves.
  for (const t of used) {
    const known = kept.find((k) => same(k, project, t, job))
    try {
      const buffer =
        known?.buffer ??
        (await print(project, t, { rate, length, from, to, signal }, (part) =>
          onProgress((done + part) / used.length),
        ))
      prints.set(t.id, buffer)
      if (!known) kept.push({ project, track: t, job, buffer })
      while (kept.length > 1 && weigh(kept) > keptLimit) kept.shift()
    } catch (e) {
      signal?.throwIfAborted()
      const why =
        e instanceof Error && e.message === 'stopped' ? 'The plugin stopped unexpectedly.' : errorText(e)
      throw Error('Couldn’t render ' + t.name + ' with ' + t.plugin!.name + '. ' + why)
    }
    onProgress(++done / used.length)
  }
  clearTimeout(forget)
  forget = window.setTimeout(() => (kept = []), 60000)
  return prints
}
