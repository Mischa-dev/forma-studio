import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

// Only the downloadable offline ZIP needs these source distributions. Never
// request a source archive during a studio build, sign-in or media operation.
const distributions = [
  [
    'FFmpeg',
    'FFmpeg/FFmpeg',
    '60a2818f76dcd1fee3155b1791304af104a0fc1b',
    '50cac4cd224ec15e613b2180e654466a2ee25f86dde77c88228b80cda69f7351',
  ],
  [
    'LibRaw',
    'LibRaw/LibRaw',
    'b860248a89d9082b8e0a1e202e516f46af9adb29',
    'f5da1e522ea195b54b30f3ff105ef2193daa04ea165dea825b4d6fe9d886395b',
  ],
  [
    'libraw-wasm',
    'colorhythm/libraw-wasm',
    '9b0f59a5e0f6d3d12a8f6fa594015ef4f30a6e95',
    '58de7e723dfd86beb9bf31aa6fd10d6c19022a28688ecf25cfed7b3959838863',
  ],
  [
    'libheif',
    'strukturag/libheif',
    '12a259a5882dd99d45ec5fc77e296a3b620d1e2e',
    'e08529036ec998e6f27ab5c88a487f2ba3fb6a8eb9bb3b51b1d69563e0f9450c',
  ],
  [
    'libde265',
    'strukturag/libde265',
    '17bb8d9fcea62db8cdeb0fc7ef8d15dbd19a22e4',
    '84c331a8a5a397eba6dcf36dc0378b685eb82885ee08042f0071ef008bad2092',
  ],
  [
    'lame-3.100',
    'https://downloads.sourceforge.net/project/lame/lame/3.100/lame-3.100.tar.gz',
    '',
    'ddfe36cab873794038ae2c1210557ad34857a4b6bdc515785d1da9e175b1da1e',
  ],
]
export async function sourcePackages(lock, add) {
  for (const [name, version] of Object.entries({
    '@mediabunny/aac-encoder': '1.66.7',
    '@mediabunny/mp3-encoder': '1.66.7',
    mediabunny: '1.66.7',
    '@colorhythm/libraw-wasm': '1.1.1',
    'libheif-js': '1.23.7',
    'onnxruntime-web': '1.31.1',
    'onnxruntime-common': '1.31.1',
  })) {
    if (lock['node_modules/' + name].version !== version)
      throw Error('Check upstream versions, source packages and notices for ' + name + ' before packaging.')
  }
  for (const [name, path, sha, digest] of distributions) {
    const file = name + '.tar.gz'
    let buf
    if (process.env.FORMA_SOURCES) buf = await readFile(join(process.env.FORMA_SOURCES, file))
    else {
      const url = sha ? 'https://codeload.github.com/' + path + '/tar.gz/' + sha : path
      const response = await fetch(url, { signal: AbortSignal.timeout(120000) })
      if (!response.ok)
        throw Error('Unable to fetch ' + name + ' sources (' + response.status + '). Check ' + url)
      buf = Buffer.from(await response.arrayBuffer())
    }
    if (createHash('sha256').update(buf).digest('hex') !== digest)
      throw Error('Unexpected archive checksum for ' + file)
    add('Source/Upstream/' + file, buf)
  }
}
