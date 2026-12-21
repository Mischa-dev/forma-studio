// When each track last has something to play. The mixer rests a track's
// effects once its sound has died away and wakes them before the next note.
export type Activity = { until: number; wake?: () => void }
const strips = new WeakMap<AudioNode, Activity>()
export const follow = (out: AudioNode, activity: Activity) => void strips.set(out, activity)
/** Count sound sent to `node` as sound on the strip it plays into. */
export function relay(node: AudioNode, out: AudioNode) {
  const strip = strips.get(out)
  if (strip) strips.set(node, strip)
}
/** Note that `out` will be making sound until this time on the audio clock. */
export function sounding(out: AudioNode, until: number) {
  const strip = strips.get(out)
  if (!strip) return
  strip.until = Math.max(strip.until, until)
  strip.wake?.()
}
