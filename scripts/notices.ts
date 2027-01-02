import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
const packages = [
  '@fontsource-variable/inter',
  '@fontsource/ibm-plex-mono',
  '@fontsource/anton',
  '@fontsource-variable/bodoni-moda',
  '@fontsource-variable/space-grotesk',
  '@vexflow-fonts/bravura',
  '@tonejs/midi',
  'midi-file',
  'ag-psd',
  'base64-js',
  'pako',
  'mediabunny',
  '@mediabunny/aac-encoder',
  '@mediabunny/mp3-encoder',
  'pathkit-wasm',
  'svgpath',
  'fontkit',
  'dfa',
  'brotli',
  'restructure',
  'unicode-trie',
  'unicode-properties',
  '@colorhythm/libraw-wasm',
  'libheif-js',
  'typed-cstruct',
  'onnxruntime-web',
  'onnxruntime-common',
  'gifenc',
  'lucide-react',
  'fflate',
  'react',
  'react-dom',
  'scheduler',
  'zod',
  'quickjs-emscripten-core',
  '@jitl/quickjs-ffi-types',
  '@jitl/quickjs-singlefile-mjs-release-sync',
  '@codemirror/state',
  '@codemirror/view',
  '@codemirror/commands',
  '@codemirror/language',
  '@codemirror/lang-javascript',
  '@codemirror/lint',
  '@codemirror/search',
  '@codemirror/autocomplete',
  '@lezer/common',
  '@lezer/highlight',
  '@lezer/lr',
  '@lezer/javascript',
  'style-mod',
  'w3c-keyname',
  'crelt',
  '@marijn/find-cluster-break',
]
// A few published npm packages omit their license or contain works under
// different terms. Retain the upstream notices even after minification.
const extras: Record<string, string[]> = {
  'onnxruntime-common': ['third-party/onnxruntime/LICENSE'],
  'onnxruntime-web': ['third-party/onnxruntime/LICENSE', 'third-party/onnxruntime/ThirdPartyNotices.txt'],
  dfa: ['third-party/typography/MIT.txt'],
  brotli: ['third-party/typography/MIT.txt', 'third-party/typography/Apache-2.0.txt'],
  '@mediabunny/aac-encoder': [
    'node_modules/@mediabunny/aac-encoder/licenses/ffmpeg/LICENSE.md',
    'node_modules/@mediabunny/aac-encoder/licenses/ffmpeg/COPYING.LGPLv2.1',
  ],
  '@mediabunny/mp3-encoder': [
    'node_modules/@mediabunny/mp3-encoder/licenses/lame/LICENSE',
    'node_modules/@mediabunny/mp3-encoder/licenses/lame/COPYING',
  ],
  '@colorhythm/libraw-wasm': ['COPYRIGHT', 'LICENSE.LGPL', 'LICENSE.CDDL'].map(
    (p) => 'node_modules/@colorhythm/libraw-wasm/LibRaw/' + p,
  ),
  'libheif-js': ['node_modules/libheif-js/libheif-wasm/LICENSE'],
}
export function notices(root: string, additional: Iterable<string> = []) {
  const read = (name: string) => readFileSync(join(root, name), 'utf8')
  const lock = JSON.parse(read('package-lock.json')).packages
  const texts = [read('third-party/SOURCES.txt')]
  for (const pkg of [...new Set([...packages.map((name) => 'node_modules/' + name), ...additional])].sort()) {
    const name = pkg.split('node_modules/').at(-1)!
    const content = readdirSync(join(root, pkg), { withFileTypes: true })
      .filter((f) => f.isFile() && /^(licen[sc]e|notice|third-party-license)(\.|$)/i.test(f.name))
      .map((f) => read(pkg + '/' + f.name))
    content.push(...(extras[name] || []).map(read))
    if (!content.length) throw Error('Missing license for ' + pkg)
    if (name === 'pako') content.push(read(pkg + '/lib/zlib/inflate.js').split('const adler32')[0])
    if (name === 'brotli')
      content.unshift('Brotli decoder · Copyright 2013 Google Inc. All Rights Reserved. Apache License 2.0')
    const id = name + ' ' + lock[pkg].version
    texts.push(id + '\n' + '='.repeat(id.length) + '\n\n' + content.join('\n'))
  }
  texts.push('Whisper · optional models\n' + read('third-party/whisper/LICENSE'))
  texts.push('MonkSynth · singing engine, ported to TypeScript\n' + read('third-party/monksynth/LICENSE'))
  texts.push('CLIP · optional model for searching footage\n' + read('third-party/clip/LICENSE'))
  texts.push('EdgeTAM · recognizing and following objects\n' + read('third-party/edgetam/LICENSE'))
  texts.push('SCNet · splitting songs into parts\n' + read('third-party/scnet/LICENSE'))
  texts.push('LaMa · filling gaps in pictures\n' + read('third-party/lama/LICENSE'))
  texts.push('BiRefNet · finding the subject of a picture\n' + read('third-party/birefnet/LICENSE'))
  texts.push('ViTMatte · picking out hair and fine edges\n' + read('third-party/vitmatte/LICENSE'))
  for (const file of [
    'sounds/CREDITS.txt',
    'sounds/CC0-1.0.txt',
    'instruments/LICENSE.txt',
    'instruments/STUDIO-CREDITS.txt',
  ])
    texts.push(read('public/' + file))
  return texts.join('\n\n')
}
