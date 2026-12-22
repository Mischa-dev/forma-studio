// Apart from touch.ts, so code that also runs without the interface doesn't load React.
/** A tap is over before it is acted on, so a drag that starts from one ends at once. */
export const wasTap = (e: object) => 'tapped' in e

const pinched = 'forma:pinch'
/** Two fingers are zooming `el`, so whatever the first one had started there is taken back. */
export const startPinch = (el: Element) => window.dispatchEvent(new CustomEvent(pinched, { detail: el }))
export function onPinch(e: { pointerType: string; currentTarget: EventTarget }, cancel: () => void) {
  if (e.pointerType !== 'touch') return () => {}
  const target = e.currentTarget as Node
  const listen = (ev: Event) => (ev as CustomEvent<Element>).detail.contains(target) && cancel()
  window.addEventListener(pinched, listen)
  return () => window.removeEventListener(pinched, listen)
}
