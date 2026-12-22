import { makeFx } from './fx'
import { mixFolders } from './folderMix'
import { type Project, type Track, type Duck, type Bus, type Band, uid, clamp } from './model'
export type Route = { dry: boolean; returns: Set<string> }
export const busKey = (id: string) => '@bus:' + id
export const sendKinds = ['plate', 'reverb', 'delay', 'chorus', 'shimmer', 'compressor'] as const
export function createBus(p: Project, kind: Bus['kind'], fx: (typeof sendKinds)[number] = 'plate'): Bus {
  const buses = p.buses || []
  if (buses.length >= 16) throw Error('A mixer can have up to 16 group and return channels.')
  const index = buses.filter((b) => b.kind === kind).length
  const colors = ['#a595ff', '#efa068', '#63d1e6', '#f899bb', '#f1cc6c', '#71dfb0']
  return {
    id: uid(),
    kind,
    color: colors[(buses.length + 1) % colors.length],
    name: kind === 'group' ? 'Group ' + (index + 1) : fx[0].toUpperCase() + fx.slice(1) + ' ' + (index + 1),
    mute: false,
    solo: false,
    volume: 1,
    pan: 0,
    fx: kind === 'aux' ? [makeFx(fx, {}, 1)] : undefined,
  }
}
export function removeBus(p: Project, id: string) {
  const buses = (p.buses || []).filter((b) => b.id !== id)
  return {
    ...p,
    buses,
    tracks: p.tracks.map((t) =>
      t.output === id || t.sends?.some((send) => send.id === id)
        ? { ...t, output: t.output === id ? undefined : t.output, sends: t.sends?.filter((s) => s.id !== id) }
        : t,
    ),
  }
}
export function sendLevel(t: Track, id: string, level: number, pre?: boolean) {
  const sends = t.sends?.filter((s) => s.id !== id) || []
  const current = t.sends?.find((s) => s.id === id)
  if (level > 0 || pre) sends.push({ id, level: clamp(level, 0, 1), pre: pre ?? current?.pre ?? false })
  return sends
}
export function duckSettings(source: string): Duck {
  return { source, threshold: -30, ratio: 6, attack: 4, release: 190, depth: 0.78, off: false }
}
// Groups are parallel output destinations. Aux inputs can only come from tracks,
// so users can add a send without ever creating a feedback path.
export function routing(p: Project): Map<string, Route> {
  const { tracks, buses = [] } = mixFolders(p)
  const groups = new Map(buses.filter((b) => b.kind === 'group').map((b) => [b.id, b]))
  const returns = buses.filter((b) => b.kind === 'aux' && !b.mute)
  const anySolo = tracks.some((t) => t.solo) || buses.some((b) => b.solo)
  return new Map(
    tracks.map((t) => {
      const group = t.output ? groups.get(t.output) : undefined
      const allow = !t.mute && !group?.mute
      const dry = allow && (!anySolo || t.solo || !!group?.solo)
      const feeds = new Set(returns.filter((bus) => allow && (dry || bus.solo)).map((b) => b.id))
      return [t.id, { dry, returns: feeds }]
    }),
  )
}
export const defaultBands = (): Band[] => [
  { id: uid(), type: 'highpass', freq: 40, q: 0.7071, gain: 0, off: true },
  { id: uid(), type: 'lowshelf', freq: 100, q: 0.7071, gain: 0, off: false },
  { id: uid(), type: 'peaking', freq: 330, q: 1.25, gain: 0, off: false },
  { id: uid(), type: 'peaking', freq: 1200, q: 1, gain: 0, off: false },
  { id: uid(), type: 'peaking', freq: 3500, q: 1.25, gain: 0, off: false },
  { id: uid(), type: 'highshelf', freq: 8900, q: 0.7071, gain: 0, off: false },
  { id: uid(), type: 'lowpass', freq: 17000, q: 0.7071, gain: 0, off: true },
]
export const eqPresets = {
  'Vocal presence': [
    [0, 90],
    [2, 275, -2.5],
    [4, 3700, 2.5],
    [5, 10800, 2],
  ],
  'Bright & airy': [
    [2, 350, -1],
    [5, 7800, 3.5],
  ],
  'Warm bass': [
    [0, 28],
    [1, 120, 3],
    [2, 425, -2],
    [4, 2600, 1.5],
  ],
  'Acoustic clarity': [
    [0, 70],
    [2, 245, -3],
    [3, 1700, 1.6],
    [5, 9300, 1.8],
  ],
  Telephone: [
    [0, 520],
    [3, 1600, 4],
    [6, 3200],
  ],
  'Soft top': [
    [5, 6600, -3],
    [6, 14900],
  ],
  'Master polish': [
    [0, 24],
    [1, 80, 1],
    [2, 300, -0.8],
    [5, 10000, 1],
  ],
} as const
export function bandPreset(key: keyof typeof eqPresets) {
  const result = defaultBands()
  for (const row of eqPresets[key]) {
    const [index, freq] = row
    result[index] = { ...result[index], off: false, freq, gain: row.length === 3 ? row[2] : 0 }
  }
  return result
}
export const hasGain = (k: Band['type']) => k === 'peaking' || k === 'lowshelf' || k === 'highshelf'
export const dbQ = (band: Band) =>
  band.type === 'highpass' || band.type === 'lowpass' ? 20 * Math.log10(band.q) : band.q

// Track numbers are one-based in the SDK and the mixer.
export function routeSelection(
  p: Project,
  tracks: number[],
  config: { name?: string; effect?: (typeof sendKinds)[number]; level?: number; pre?: boolean } = {},
) {
  const ids = new Set(tracks)
  if (!ids.size || tracks.some((n) => !Number.isInteger(n) || !p.tracks[n - 1]))
    throw Error('Select valid track numbers.')
  const bus = createBus(p, config.effect ? 'aux' : 'group', config.effect)
  if (config.name?.trim()) bus.name = config.name.trim().slice(0, 60)
  return {
    ...p,
    buses: [...(p.buses || []), bus],
    tracks: p.tracks.map((t, i) =>
      !ids.has(i + 1)
        ? t
        : bus.kind === 'group'
          ? { ...t, output: bus.id }
          : {
              ...t,
              sends: [
                ...(t.sends || []),
                { id: bus.id, level: config.level ?? 0.25, pre: config.pre ?? false },
              ],
            },
    ),
  }
}
