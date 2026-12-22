import { download, kept, verified, type Status } from '../localModels'
export type Size = 'tiny' | 'base'
export type RequestSettings = { size: Size; language: string; translate: boolean }
export type Segment = { start: number; end: number; text: string }
export type Transcript = { segments: Segment[]; language: string }
export type RecognitionFiles = {
  config: ArrayBuffer
  vocab: ArrayBuffer
  encoder: ArrayBuffer
  decoder: ArrayBuffer
}
export type { Status }

export const languages =
  'en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su'.split(
    ' ',
  )
const data = {
  tiny: {
    version: 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7',
    encoder: ['2af4a414ca47aa30f61246017e5fe82b0a8d229281d1255ba666a2a7f6b84d19', 10124990],
    decoder: ['25e807a962b6349356d0ea5d0dfe530b7e5bf0e2a484aeca0359d03143faddd3', 30719241],
    config: ['f5c67e5a4f7102f8cb4d058bc95da276bbc19eeec997267c3bb0f25ef68facd1', 3772],
  },
  base: {
    version: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
    encoder: ['5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46', 23201314],
    decoder: ['fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b', 53693315],
    config: ['61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0', 3832],
  },
} as const
export const sizes: Size[] = ['tiny', 'base']
export const manifest = (size: Size) => {
  const pkg = data[size]
  const host = 'https://huggingface.co/onnx-community/whisper-' + size + '/resolve/' + pkg.version + '/'
  const asset = (name: keyof RecognitionFiles, file: string, [sha, bytes]: readonly [string, number]) => ({
    name,
    sha,
    bytes,
    url: host + file,
    path: '/speech/' + sha + '.bin',
  })
  return [
    asset('vocab', 'vocab.json', [
      '50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a',
      1036584,
    ]),
    asset('config', 'generation_config.json', pkg.config),
    asset('encoder', 'onnx/encoder_model_quantized.onnx', pkg.encoder),
    asset('decoder', 'onnx/decoder_model_merged_quantized.onnx', pkg.decoder),
  ]
}
export { verified }
const cacheName = (size: Size) => 'forma-whisper-' + size + '-q8-v1'
export const installed = (size: Size) => kept(cacheName(size), manifest(size))
export async function uninstall(size: Size) {
  if (typeof caches !== 'undefined') await caches.delete(cacheName(size))
}
export const acquire = (size: Size, signal: AbortSignal, status: Status, localOnly = false) =>
  download(cacheName(size), manifest(size), signal, status, localOnly)
