import { z } from 'zod'
import { targets, type Track, type Project } from '../model'
import { initial, points, orderedPoints, curvePatch, valueAt, lanes, toValue } from '../automation'
import { active } from '../orbit/schema'
import { singing } from '../monk/schema'
const track = z.int().positive().optional(),
  bus = z.int().min(1).max(16)
const unit = z.number().min(0).max(1)
const beat = z.number().min(0).max(32768)
export const busEdit = z.strictObject({
  busMix: bus.describe('One-based group or return number.'),
  settings: z.strictObject({
    name: z.string().trim().min(1).max(120).optional(),
    volume: unit.optional(),
    pan: z.number().min(-1).max(1).optional(),
    mute: z.boolean().optional(),
    solo: z.boolean().optional(),
  }),
})
export const sendEdit = z.strictObject({
  sendMix: bus.describe('Existing return number from the project bus list.'),
  track,
  level: unit,
  pre: z.boolean().optional(),
})
export const rideEdit = z.strictObject({
  ride: z.enum(['volume', ...targets]),
  track,
  from: beat.describe('Start boundary, retained at the original value.'),
  to: beat.describe('End boundary, retained at the original value.'),
  points: z
    .array(z.tuple([beat, z.number().min(0).max(4)]))
    .min(1)
    .max(512)
    .describe(
      'Strictly increasing [absolute beat, normalized value] inside the range. Volume is a 0–4 multiplier. Other lanes use 0–1.',
    ),
})
type Ride = z.infer<typeof rideEdit>
function segment(t: Track, a: Ride) {
  const k = a.ride
  if ((k === 'macroX' || k === 'macroY') && !active(t) && !singing(t))
    throw Error('Choose an Orbit or MonkSynth track to draw a macro ride.')
  if (k === 'bend' && (t.instrument === 'audio' || t.instrument === 'drums'))
    throw Error('Draw pitch bend on a melodic track.')
  const existing = points(t, k)
  const sorted = orderedPoints(existing)
  if (sorted.length !== existing.length)
    throw Error('Multiple points share a beat. Resolve those points before drawing a ride.')
  if (k === 'cutoff') {
    // The mixer caps cutoff before interpolating in Hz. On a high ramp,
    // one normalized midpoint cannot preserve both 44.1 and 48 kHz playback.
    // Leave it intact and ask for existing knots rather than changing its slope.
    for (const beat of [a.from, a.to]) {
      const i = sorted.findIndex((p) => p.beat >= beat)
      if (i <= 0 || sorted[i].beat === beat) continue
      const left = sorted[i - 1].value,
        right = sorted[i].value
      const low = toValue('cutoff', Math.min(left, right)),
        high = toValue('cutoff', Math.max(left, right))
      if ([44100, 48000].some((rate) => low < rate * 0.48 && high > rate * 0.48))
        throw Error(
          'This cutoff ramp reaches the audio rate limit. Start and end on existing points to preserve playback.',
        )
    }
  }
  let prev = a.from
  for (const [beat, value] of a.points) {
    if (!(beat > prev && beat < a.to))
      throw Error('Place each point strictly inside the range, in ascending beat order.')
    if (k !== 'volume' && value > 1)
      throw Error('Use 0–1 values for this lane; only volume supports gain up to 4.')
    prev = beat
  }
  const boundary = (beat: number) => ({ beat, value: valueAt(sorted, beat, initial(t, k)) })
  // Anchors retain the original interpolation on both untouched sides, even
  // if no point preceded the selected range or the lane was originally empty.
  const next = [
    ...sorted.filter((p) => p.beat < a.from),
    boundary(a.from),
    ...a.points.map(([beat, value]) => ({ beat, value })),
    boundary(a.to),
    ...sorted.filter((p) => p.beat > a.to),
  ]
  if (next.length > 16384)
    throw Error('This lane exceeds 16,384 points. Shorten the pass or simplify it first.')
  return curvePatch(t, k, next)
}
export function mixerEdit(
  project: Project,
  track: Track | undefined,
  a: Ride | z.infer<typeof sendEdit> | z.infer<typeof busEdit>,
): Project {
  if ('busMix' in a) {
    const bus = project.buses?.[a.busMix - 1]
    if (!bus) throw Error('Inspect the bus list and use a current bus number.')
    if (!Object.keys(a.settings).length) throw Error('Specify at least one group or return setting.')
    return { ...project, buses: project.buses!.map((b) => (b === bus ? { ...bus, ...a.settings } : b)) }
  }
  if (!track) throw Error('Inspect the project and select an existing track.')
  let patch: Partial<Track>
  if ('sendMix' in a) {
    const bus = project.buses?.[a.sendMix - 1]
    const send = track.sends?.find((x) => x.id === bus?.id)
    if (bus?.kind !== 'aux' || !send)
      throw Error('Choose an existing return send for that track. Use sendTracks to create a new return.')
    patch = {
      sends: track.sends!.map((x) => (x === send ? { ...x, level: a.level, pre: a.pre ?? x.pre } : x)),
    }
  } else patch = segment(track, a)
  return { ...project, tracks: project.tracks.map((t) => (t === track ? { ...t, ...patch } : t)) }
}
export function rideSummary(track: Track, first = 1) {
  return lanes.flatMap((lane) => {
    const data = points(track, lane)
    if (!data.length) return []
    return [
      {
        lane,
        first,
        total: data.length,
        points: data.slice(first - 1, first + 23).map((p) => [p.beat, p.value]),
      },
    ]
  })
}
