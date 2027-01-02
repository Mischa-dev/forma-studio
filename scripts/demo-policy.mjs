/** What the demo's pages may load: their own files, and nothing from or to anywhere else. */
export const policy = (hashes) =>
  [
    "default-src 'self'",
    "script-src 'self' blob: 'wasm-unsafe-eval' " + hashes.join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob: data:",
    "font-src 'self' blob: data:",
    "connect-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')

/** What the web host should send with each file. */
export const headers = (rules) => ({
  '/*': {
    'Content-Security-Policy': rules,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  },
  // Splitting songs and finding objects may use every processor core only in pages kept apart from others.
  '/models/split.html': { 'Document-Isolation-Policy': 'isolate-and-credentialless' },
  '/models/room.html': { 'Document-Isolation-Policy': 'isolate-and-credentialless' },
})
