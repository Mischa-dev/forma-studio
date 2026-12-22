// The timeline is one wide element, and browsers stop at about 17 million
// pixels. Two pixels per sample is as close as there is anything to see.
const widest = 16e6,
  finest = 96000
/** How many times wider than the window the timeline can get. */
export const deepestZoom = (fit: number, seconds: number) =>
  fit > 0 ? Math.max(6, Math.min(widest, seconds * finest) / fit) : 6

/** The snap to use at this scale. Close up, a grid step can be wider than the
 * window, so it halves until it fits. With snap off, a pixel is the limit. */
export function fineSnap(snap: number, total: number, width: number) {
  const beat = width / total
  if (!(beat > 0)) return snap
  if (snap <= 0.01) return Math.min(snap, 1 / beat)
  while (snap * beat > 1200) snap /= 2
  return snap
}
