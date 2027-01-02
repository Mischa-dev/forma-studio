import { rawExtensions } from './photo/develop/profile'

// Work out what a file is from its contents. The name and the type the browser
// reports are only hints: files lose their extension in messages and downloads.
export type FileKind =
  | 'song'
  | 'project'
  | 'folder'
  | 'midi'
  | 'score'
  | 'image'
  | 'photoshop'
  | 'raw'
  | 'vector'
  | 'video'
  | 'audio'
  | 'captions'
  | 'font'
  | 'look'
  | 'sounds'
  | 'unknown'
export type Sorted = {
  file: File
  kind: FileKind
  /** What it is in plain words, with its article. */
  label: string
  /** Set when Forma knows the format but cannot open it. */
  help?: string
  /** The ZIP it was inside. */
  from?: string
}
/** The list inside a downloaded project folder. */
export const bundleName = 'forma-folder.json'
type Found = { kind: FileKind; ext: string; mime: string; label: string; help?: string }
const kinds: Record<FileKind, string> = {
  song: 'a Forma song',
  project: 'a Forma project',
  folder: 'a Forma project folder',
  midi: 'a MIDI file',
  score: 'a music score',
  image: 'a picture',
  photoshop: 'a Photoshop file',
  raw: 'a camera RAW photo',
  vector: 'an SVG drawing',
  video: 'a video',
  audio: 'a sound',
  captions: 'a captions file',
  font: 'a font',
  look: 'a color look',
  sounds: 'a ZIP of sounds',
  unknown: 'a file',
}
const found = (kind: FileKind, ext: string, mime = '', label = kinds[kind], help?: string): Found => ({
  kind,
  ext,
  mime,
  label,
  help,
})
const cannot = (label: string, help: string, ext = '') => found('unknown', ext, '', label, help)

// The first extension is the one given to a file that has lost its own.
const formats: [string, FileKind, string][] = [
  ['png', 'image', 'image/png'],
  ['jpg jpeg jfif', 'image', 'image/jpeg'],
  ['webp', 'image', 'image/webp'],
  ['gif', 'image', 'image/gif'],
  ['avif', 'image', 'image/avif'],
  ['bmp', 'image', 'image/bmp'],
  ['heic heif', 'image', 'image/heic'],
  ['tif tiff', 'image', 'image/tiff'],
  ['mp4', 'video', 'video/mp4'],
  ['mov qt', 'video', 'video/quicktime'],
  ['m4v', 'video', 'video/x-m4v'],
  ['webm mkv', 'video', 'video/webm'],
  ['ogv', 'video', 'video/ogg'],
  ['wav wave', 'audio', 'audio/wav'],
  ['mp3', 'audio', 'audio/mpeg'],
  ['m4a m4b', 'audio', 'audio/mp4'],
  ['aac', 'audio', 'audio/aac'],
  ['flac', 'audio', 'audio/flac'],
  ['ogg oga opus', 'audio', 'audio/ogg'],
  ['weba', 'audio', 'audio/webm'],
  ['aif aiff aifc', 'audio', 'audio/aiff'],
  ['caf', 'audio', 'audio/x-caf'],
  ['mid midi kar', 'midi', 'audio/midi'],
  ['musicxml xml', 'score', 'application/vnd.recordare.musicxml+xml'],
  ['mxl', 'score', 'application/vnd.recordare.musicxml'],
  ['psd psb', 'photoshop', 'image/vnd.adobe.photoshop'],
  ['svg', 'vector', 'image/svg+xml'],
  ['srt', 'captions', 'text/plain'],
  ['vtt', 'captions', 'text/vtt'],
  ['lrc', 'captions', 'text/plain'],
  ['ttf ttc', 'font', 'font/ttf'],
  ['otf otc', 'font', 'font/otf'],
  ['woff', 'font', 'font/woff'],
  ['woff2', 'font', 'font/woff2'],
  ['cube', 'look', 'text/plain'],
]
const raws = rawExtensions.split(',').map((e) => e.slice(1))
const known = new Set([...formats.flatMap(([e]) => e.split(' ')), ...raws, 'forma', 'json', 'zip'])
/** Every extension Forma can sort, for file pickers. */
export const anyFile = [
  '.forma,.json,.zip,image/*,audio/*,video/*',
  ...formats.flatMap(([e]) => e.split(' ').map((x) => '.' + x)),
  rawExtensions,
].join(',')

function byExtension(ext: string): Found | undefined {
  if (raws.includes(ext)) return found('raw', ext)
  const row = formats.find(([e]) => e.split(' ').includes(ext))
  return row && found(row[1], row[0].split(' ')[0], row[2])
}
const format = (ext: string) => byExtension(ext)!
const extensionOf = (name: string) => /\.([a-z0-9]{1,8})$/i.exec(name.trim())?.[1].toLowerCase() || ''

async function text(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return s
}

// MP4, QuickTime and WebM hold either a movie or sound alone.
async function moving(file: File, video: Found, audio: Found, ext: string) {
  const hint = byExtension(ext)
  if (hint?.kind === 'audio' || file.type.startsWith('audio/')) return audio
  if (hint?.kind === 'video') return { ...hint, label: video.label }
  try {
    const { Input, BlobSource, ALL_FORMATS } = await import('mediabunny')
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
    try {
      return (await input.getPrimaryVideoTrack()) ? video : audio
    } finally {
      input.dispose()
    }
  } catch {
    return video
  }
}

/** The names in an archive's list, one on each line. */
function listed(raw: string) {
  const names: string[] = []
  // The list, and the first file itself for a download that was cut short.
  for (const [mark, length, start] of [
    ['PK\x01\x02', 28, 46],
    ['PK\x03\x04', 26, 30],
  ] as const)
    for (let i = raw.indexOf(mark); i >= 0; i = raw.indexOf(mark, i + 4))
      names.push(raw.substr(i + start, raw.charCodeAt(i + length) + raw.charCodeAt(i + length + 1) * 256))
  return names.join('\n')
}
async function zipped(file: File): Promise<Found> {
  // The list of names sits at the end of an archive.
  const names = (await text(file.slice(-262144))) + (await text(file.slice(0, 4096)))
  const list = listed(names)
  // Its projects are inside it whole, so look for the folder first.
  if (names.includes(bundleName)) return found('folder', 'forma', 'application/zip')
  if (names.includes('project.json')) return found('project', 'forma', 'application/zip')
  if (names.includes('META-INF/container.xml') && !names.includes('epub')) return format('mxl')
  if (names.includes('word/') || names.includes('ppt/') || names.includes('xl/'))
    return cannot('an Office document', 'Save its pages as pictures, then drop those in.')
  // Font sites hand out ZIP files.
  if (/\.(ttf|otf|ttc|otc|woff2?)$/im.test(list)) return found('font', 'zip', 'application/zip', 'a ZIP of fonts')
  // Stems are often downloaded together.
  if (/\.(wav|wave|mp3|m4a|aac|flac|ogg|opus|aiff?|caf)$/im.test(list)) return found('sounds', 'zip', 'application/zip')
  return cannot('a ZIP archive', 'Open it on your computer, then drop in the files from inside.')
}

async function look(file: File, ext: string): Promise<Found | undefined> {
  const head = await text(file.slice(0, 4096))
  const at = (s: string, i = 0) => head.startsWith(s, i)
  if (at('\x89PNG')) return format('png')
  if (at('\xff\xd8\xff')) return format('jpg')
  if (at('GIF8')) return format('gif')
  if (at('8BPS\0\x02'))
    return cannot('a large Photoshop file (PSB)', 'In Photoshop, save it as a PSD first.', 'psb')
  if (at('8BPS')) return format('psd')
  if (at('RIFF') || at('RF64') || at('BW64')) {
    if (at('WAVE', 8)) return format('wav')
    if (at('WEBP', 8)) return format('webp')
    if (at('RMID', 8)) return cannot('a MIDI file in an old wrapper', 'Export it again as a .mid file.')
    if (at('AVI ', 8)) return cannot('an AVI video', 'Convert it to MP4 first, for example with HandBrake.')
  }
  if (at('FORM') && (at('AIFF', 8) || at('AIFC', 8))) return format('aif')
  if (at('caff')) return format('caf')
  if (at('fLaC')) return format('flac')
  if (at('OggS')) return /\x80theora|\x01video/.test(head) ? format('ogv') : format('ogg')
  if (at('MThd')) return format('mid')
  if (at('FUJIFILMCCD-RAW')) return found('raw', 'raf')
  if (at('IIRO') || at('IIRS') || at('MMOR')) return found('raw', 'orf')
  if (at('IIU\0')) return found('raw', 'rw2')
  if (at('FOVb')) return found('raw', 'x3f')
  if (at('II*\0') || at('MM\0*')) {
    // Most camera files are TIFF inside. Only the camera's own extension or
    // maker mark separates them from a scanned picture.
    if (raws.includes(ext)) return found('raw', ext)
    if (at('CR', 8)) return found('raw', 'cr2')
    if (/NIKON/.test(head)) return found('raw', 'nef')
    if (/SONY/.test(head)) return found('raw', 'arw')
    return format('tif')
  }
  if (at('ftyp', 4)) {
    const brands = head.slice(8, 40)
    if (/avif|avis/.test(brands)) return format('avif')
    if (/heic|heix|hevc|heim|heis|mif1|msf1/.test(brands)) return format('heic')
    if (at('crx ', 8)) return found('raw', 'cr3')
    if (at('M4A ', 8) || at('M4B ', 8)) return format('m4a')
    if (at('qt  ', 8)) return moving(file, format('mov'), format('m4a'), ext)
    return moving(file, format('mp4'), format('m4a'), ext)
  }
  if (/^.{4}(moov|mdat|wide)/s.test(head)) return format('mov')
  if (at('\x1aE\xdf\xa3')) return moving(file, format('webm'), format('weba'), ext)
  if (at('ID3')) return format('mp3')
  if (at('wOFF')) return format('woff')
  if (at('wOF2')) return format('woff2')
  if (at('OTTO')) return format('otf')
  if (at('\0\x01\0\0') || at('true') || at('ttcf')) return format('ttf')
  if (at('%PDF')) return cannot('a PDF', 'Save the page you need as a PNG or JPEG, then drop that in.')
  if (at('PK\x03\x04')) return zipped(file)
  if (at('BM') && (ext === 'bmp' || at('\0\0\0\0', 6))) return format('bmp')
  // MP3 and AAC both begin with a run of set bits.
  const a = head.charCodeAt(0),
    b = head.charCodeAt(1)
  if (a === 255 && (b & 0xf6) === 0xf0) return format('aac')
  if (a === 255 && (b & 0xe0) === 0xe0 && (b & 6) === 2 && (b & 0x18) !== 8) return format('mp3')

  const plain = head.replace(/^\xef\xbb\xbf/, '').trimStart()
  if (/^\{/.test(plain)) {
    if (ext === 'forma' || /"(tracks|bpm|beats|key)"\s*:/.test(plain))
      return found('song', 'forma', 'application/json')
    return cannot('a data file', 'If it holds Forma settings, import it from Studio settings in Music.')
  }
  if (/^(<\?xml|<!DOCTYPE|<!--|<svg|<score)/i.test(plain)) {
    if (/<svg[\s>]/i.test(plain) || ext === 'svg') return format('svg')
    if (/<score-(partwise|timewise)|MusicXML/i.test(plain) || ext === 'musicxml') return format('musicxml')
  }
  if (/^WEBVTT/.test(plain)) return format('vtt')
  if (/^\d+\s*\r?\n\d{1,2}:\d\d:\d\d[,.]\d+\s*-->/.test(plain)) return format('srt')
  if (/^\[(\d+:\d\d|ar:|ti:|al:|by:|offset:|length:)/i.test(plain)) return format('lrc')
  if (/^\s*(LUT_[13]D_SIZE|TITLE\s+"|DOMAIN_M)/m.test(plain) && /LUT_[13]D_SIZE/.test(plain))
    return format('cube')
}

export async function sortFile(file: File): Promise<Sorted> {
  const ext = extensionOf(file.name)
  let head: Found | undefined
  try {
    head = file.size ? await look(file, ext) : undefined
  } catch {
    // A dropped folder looks like a file until it is read.
    return {
      file,
      kind: 'unknown',
      label: 'something Forma couldn’t read',
      help: 'If it’s a folder, open it and drop in the files inside. If it’s in cloud storage, download it first.',
    }
  }
  if (!file.size)
    return {
      file,
      kind: 'unknown',
      label: 'empty',
      help: 'The file has nothing in it. Copy or download it again.',
    }
  const result =
    head ||
    byExtension(ext) ||
    formats
      .filter(([, , mime]) => mime === file.type.split(';')[0] && mime !== 'text/plain')
      .map(([e]) => format(e.split(' ')[0]))[0] ||
    (ext === 'forma' || ext === 'json' ? found('song', 'forma', 'application/json') : undefined)
  if (!result)
    return {
      file,
      kind: 'unknown',
      label: 'a kind of file Forma doesn’t know',
      help: 'Forma opens pictures, sounds, videos, MIDI, scores, captions, fonts and Forma projects.',
    }
  const { kind, label, help, mime } = result
  const own = byExtension(ext)
  const right =
    ext === result.ext || (own?.kind === kind && own.mime === mime) || (kind === 'song' && ext === 'json')
  const archive = (kind === 'project' || kind === 'folder') && ext === 'zip'
  let name = file.name.trim() || 'Untitled'
  if (!right && !archive && result.ext)
    name = (known.has(ext) ? name.slice(0, -ext.length - 1) || 'Untitled' : name) + '.' + result.ext
  const type = mime || file.type
  return {
    file:
      name === file.name && type === file.type
        ? file
        : new File([file], name, { type, lastModified: file.lastModified }),
    kind,
    label,
    help,
  }
}
