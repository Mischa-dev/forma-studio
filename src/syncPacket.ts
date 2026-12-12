// A recording can appear in many clips after splitting or looping a take.
// Within each independent packet, send its bytes only on the first occurrence.
// Therefore reconnecting needs no audio cache negotiation.
export const ROOM_AUDIO_LIMIT = 32 * 1024 * 1024

export function encodePacket(packet: object) {
  const recordings = new Map<string, number>()
  let total = 0
  return JSON.stringify(packet, (key, value) => {
    if (key !== 'audio' || typeof value !== 'string' || !/^data:/i.test(value)) return value
    const ref = recordings.get(value)
    if (ref !== undefined) return 'sample:' + ref
    total += value.length
    if (total > ROOM_AUDIO_LIMIT) throw new Error('Shared audio limit exceeded')
    recordings.set(value, recordings.size)
    return value
  })
}

export function decodePacket(packet: string) {
  if (!packet.includes('"sample:')) return JSON.parse(packet)
  const recordings: string[] = []
  return JSON.parse(packet, (key, value) => {
    if (key !== 'audio' || typeof value !== 'string') return value
    if (/^data:/i.test(value)) recordings.push(value)
    if (!/^sample:\d+$/.test(value)) return value
    const recording = recordings[Number(value.slice(7))]
    if (recording === undefined) throw new Error('Missing recording')
    return recording
  })
}
