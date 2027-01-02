declare const __FORMA_DEMO__: boolean
/**
 * True only in the public demo (`npm run build:demo`), which has no server:
 * projects stay in the visitor's browser. Set while building, so the normal
 * build drops everything behind it.
 */
export const demo = typeof __FORMA_DEMO__ !== 'undefined' && __FORMA_DEMO__
export const notInDemo = 'This isn’t in the demo, because it needs the full version of Forma.'
