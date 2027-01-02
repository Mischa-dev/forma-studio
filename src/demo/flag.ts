declare const __FORMA_DEMO__: boolean
/**
 * True only in the public demo (`npm run build:demo`), which has no server:
 * projects stay in the visitor's browser. Set while building, never by a visitor,
 * so the normal build can't become the demo or the other way round.
 */
export const demo = typeof __FORMA_DEMO__ !== 'undefined' && __FORMA_DEMO__
export const notInDemo = 'This isn’t in the demo, because it needs the full version of Forma.'
/** A project file leaves the browser, so the demo's reminder can rest. */
export function noteDownload(name: string) {
  if (demo && name.endsWith('.forma')) void import('./kept').then((m) => m.copySaved())
}
