import { uid, clamp, type Project, type Track, type BeatUnit } from './model'
import { meter, timing, ordered, maxTempoPoints, maxMeters } from './conductor'
import { bandPreset, createBus, duckSettings, eqPresets, sendKinds, sendLevel } from './routing'

type Reply = { message: string; ok: boolean }
const yes = (message: string) => ({ ok: true, message })
const no = (message: string) => ({ ok: false, message })
const remove = /\b(clear|remove|delete|erase|reset)\b/
// Works on a proposed copy. Never mutate point arrays or objects that a
// previous undo step might still reference.
export function conduct(s: string, p: Project, playhead: number): Reply | undefined {
  const bar = s.match(/\b(?:bar|measure)\s*#?\s*(\d+)\b/)
  const fractional = s.match(/\b(\d+)\s*\/\s*(\d+)\b/)
  const signature =
    /\b(meter|time signature|metre|signature)\b/.test(s) ||
    (fractional &&
      /\b(switch|change|move|go|set time|set it|set the song)\b/.test(s) &&
      !/\b(quantize|quantise|grid|swing|snap|delay)\b/.test(s))
  const tempo = /\b(tempo|bpm|ramp|accelerando|ritardando)\b|\d\s*bpm\b/.test(s)
  if (!signature && !tempo) return
  const grid = meter(p)
  const ramp = /\b(ramp|gradually|accelerando|ritardando|smoothly|gradual)\b/.test(s)
  const over = ramp && s.match(/\b(?:over|across|in)\s+(?:the next )?(\d+)\s*bars?\b/)
  if (!signature && !bar && !over && !ramp && !remove.test(s)) return
  if (!signature && !bar && remove.test(s) && !/\b(tempo changes?|tempo map|tempo points?|ramp)\b/.test(s))
    return
  const at = bar ? +bar[1] - 1 : over ? grid.bar(playhead) : 0
  const target = over ? at + +over[1] : at
  const start = grid.start(at),
    beat = grid.start(target)
  if (at < 0 || beat > 32768 || !Number.isFinite(beat)) return no('Choose a bar inside the arrangement.')
  const label = 'bar ' + (target + 1)
  if (signature) {
    if (remove.test(s)) {
      if (!p.meters?.length) return no('There are no time signature changes yet.')
      if (!bar) {
        p.meters = undefined
        return yes('Kept the opening time signature for the whole project.')
      }
      if (!p.meters.some((m) => m.beat === beat))
        return no('There is no time signature change at ' + label + '.')
      p.meters = p.meters.filter((m) => m.beat !== beat)
      return yes('Removed the time signature change at ' + label + '.')
    }
    if (!fractional) return no('Try “switch to 6/8 at bar 9”.')
    const beats = +fractional[1],
      unit = +fractional[2] as BeatUnit
    if (beats < 1 || beats > 16 || ![2, 4, 8, 16].includes(unit))
      return no('Use 1–16 beats per bar and a beat unit of 2, 4, 8 or 16.')
    if (beat === 0) {
      p.beats = beats
      p.beatUnit = unit
    } else {
      const prev = p.meters?.find((m) => m.beat === beat)
      if (!prev && (p.meters?.length || 0) >= maxMeters) return no('The time signature map is full.')
      p.meters = ordered([...(p.meters || []), { id: prev?.id ?? uid(), beat, beats, unit }])
    }
    return yes('Set ' + beats + '/' + unit + ' at ' + label + '.')
  }
  if (remove.test(s)) {
    if (!p.tempos?.length) return no('There are no tempo changes yet.')
    if (!bar) {
      if (!/\b(all|map|changes|points|ramps)\b/.test(s))
        return no('Choose a bar or say “clear all tempo changes”.')
      p.tempos = undefined
      return yes('Kept ' + p.bpm + ' BPM for the whole project.')
    }
    if (!p.tempos.some((m) => m.beat === beat)) return no('There is no tempo change at ' + label + '.')
    p.tempos = p.tempos.filter((m) => m.beat !== beat)
    return yes('Removed the tempo change at ' + label + '.')
  }
  const raw = s.replace(/\b(?:bar|measure)\s*#?\s*\d+\b|\d+\s*bars?\b/g, '')
  const bpm = Number(
    raw.match(/(\d+(?:\.\d+)?)\s*bpm\b/)?.[1] ?? raw.match(/(?:\bto\s+|\btempo\s+)(\d+(?:\.\d+)?)/)?.[1],
  )
  if (!Number.isFinite(bpm) || bpm < 20 || bpm > 400)
    return no('Choose a tempo from 20 to 400 BPM, like “ramp to 150 BPM by bar 5”.')
  if (ramp && (!target || (over && +over[1] === 0)))
    return no('Give the ramp an ending bar, like “ramp to 150 BPM by bar 5”.')
  if (beat === 0) p.bpm = bpm
  else {
    let list = p.tempos || []
    if (over && list.some((x) => x.beat > start && x.beat < beat))
      return no(
        'There are tempo points inside that ramp. Pick a shorter range or remove those changes first.',
      )
    if (over && start > 0 && !list.some((x) => x.beat === start)) {
      const time = timing(p)
      list = [
        ...list,
        { id: uid(), beat: start, bpm: time.tempo(start), ramp: !!time.segments[time.index(start)].slope },
      ]
    }
    const id = list.find((m) => m.beat === beat)?.id ?? uid()
    const next = ordered([...list, { id, beat, bpm, ramp }])
    if (next.length > maxTempoPoints) return no('The tempo map is full.')
    p.tempos = next
  }
  return yes((ramp ? 'Ramped to ' + bpm + ' BPM by ' : 'Set ' + bpm + ' BPM at ') + label + '.')
}

function channel(text: string, p: Project, current: Track) {
  const token = text.replace(/^(the |a |my )+/, '').trim()
  if (!token || /^(this|here|this track|selected track|it)$/.test(token)) return current
  const index = token.match(/^(?:track\s*)?#?(\d+)\b/)
  if (index) return p.tracks[Number(index[1]) - 1]
  const names = p.tracks.filter((t) => t.name.trim().toLowerCase() === token)
  if (names.length === 1) return names[0]
  const role = /^(kick|snare|beat|drum)s?$/.test(token) ? 'drums' : token
  const byRole = p.tracks.filter((t) => t.instrument === role || t.name.toLowerCase().includes(token))
  return byRole.length === 1 ? byRole[0] : undefined
}
const amount = (s: string, fallback: number) =>
  clamp(Number(s.match(/(\d+(?:\.\d+)?)\s*%/)?.[1] ?? fallback) / 100, 0, 1)
export function mixCommand(s: string, p: Project, t: Track): Reply | undefined {
  const duck = s.match(
    /\b(?:side[- ]?chain|duck)\s+(.+?)\s+(?:to|from|against|with|under|when|using|by)\s+(.+?)(?:\s+(?:hits|plays))?(?:\s+(?:(?:at|by|to|with)\s+)?\d+(?:\.\d+)?\s*%)?$/,
  )
  if (duck) {
    const target = channel(duck[1], p, t),
      source = channel(duck[2], p, t)
    if (!source || !target || source === target)
      return no('Choose two different tracks, like “duck track 2 under track 1 by 70%”.')
    target.duck = { ...duckSettings(source.id), depth: amount(s, 78) }
    return yes(
      'Set ' +
        target.name +
        ' to duck by up to ' +
        Math.round(100 * target.duck.depth) +
        '% when ' +
        source.name +
        ' plays.',
    )
  }
  if (/\b(?:side[- ]?chain|ducking)\b/.test(s) && /\b(remove|clear|disable|stop|turn off)\b/.test(s)) {
    if (!t.duck) return no(t.name + ' has no sidechain.')
    t.duck = undefined
    return yes('Removed the sidechain on ' + t.name + '.')
  }
  const group = s.match(
    /\b(?:group|submix|bus|route)\s+(?:the )?tracks?\s+(#?\d+(?:\s*(?:,|and|&|\+)\s*#?\d+)*)(?:\s*(?:into|in|on|to|as|called|named)\s+(?:a |the |new |group |bus |called |named )*(.+))?$/,
  )
  if (group) {
    const ids = Array.from(new Set(group[1].match(/\d+/g)?.map(Number)))
    const tracks = ids.map((i) => p.tracks[i - 1])
    if (!tracks.length || tracks.some((t) => !t)) return no('Choose track numbers in this project.')
    const name = group[2]
      ?.trim()
      .replace(/^["“]+|["”]+$/g, '')
      .trim()
    let bus = p.buses?.find((b) => b.kind === 'group' && b.name.toLowerCase() === name)
    if (!bus) {
      if ((p.buses?.length || 0) >= 16) return no('All 16 mixer buses are in use.')
      bus = createBus(p, 'group')
      if (name) bus.name = (name[0].toUpperCase() + name.slice(1)).slice(0, 64)
      p.buses = [...(p.buses || []), bus]
    }
    for (const track of tracks) track.output = bus.id
    return yes('Routed ' + tracks.map((t) => t.name).join(', ') + ' to ' + bus.name + '.')
  }
  const aux = s.match(
    /\b(?:add|create|make|give|use|set|send)\b.*?\b(plate|reverb|delay|chorus|shimmer|compressor)\s+(?:aux|return|send)\b/,
  )
  if (aux) {
    const kind = sendKinds.find((k) => k === aux[1])!
    let bus = p.buses?.find((b) => b.kind === 'aux' && b.fx?.[0]?.type === kind)
    if (!bus || /\bnew\b/.test(s)) {
      if ((p.buses?.length || 0) >= 16) return no('All 16 mixer buses are in use.')
      bus = createBus(p, 'aux', kind)
      p.buses = [...(p.buses || []), bus]
    }
    t.sends = sendLevel(t, bus.id, amount(s, 30), /\bpre[ -]?fader\b/.test(s))
    return yes('Sent ' + Math.round(amount(s, 30) * 100) + '% of ' + t.name + ' to ' + bus.name + '.')
  }
  if (/\b(?:channel eq|eq preset|parametric eq|eq profile)\b/.test(s)) {
    const key = (Object.keys(eqPresets) as (keyof typeof eqPresets)[]).find(
      (k) => s.includes(k.toLowerCase().replace(' & ', ' and ')) || s.includes(k.toLowerCase()),
    )
    const target = s.includes('master') ? p : t
    if (!key) return no('Choose a channel EQ preset like ' + Object.keys(eqPresets).join(', ') + '.')
    target.eq = bandPreset(key)
    target.eqOff = false
    return yes('Applied ' + key + ' to ' + (target === p ? 'the master' : t.name) + '.')
  }
}
