import { type Asset, type Status, download, kept } from '../localModels'

// wav2vec 2.0 base, by Facebook AI, hears letters in English speech. Its authors
// share it under Apache 2.0. Converted to ONNX and made smaller by Xenova.
const sha = 'cd5040c147381580ed73258143dd8e0c28e800a09e74ee42ee2b3e8cb4d760a3'
export const listener: Asset<'letters'>[] = [
  {
    name: 'letters',
    sha,
    bytes: 95286046,
    url: 'https://huggingface.co/Xenova/wav2vec2-base-960h/resolve/a19f851b3d42865797e410752b4c570c871e4825/onnx/model_quantized.onnx',
    path: '/speech/' + sha + '.bin',
  },
]
const cache = 'forma-wav2vec2-base-q8-v1'
export const hasListener = () => kept(cache, listener)
export const getListener = (signal: AbortSignal, status: Status) => download(cache, listener, signal, status)
