import { type Asset, type Status, download, kept } from '../localModels'

// OpenAI's CLIP ViT-B/32 puts pictures and words in one space, so a sentence
// can be compared with a frame. Converted to ONNX by Xenova, MIT licence.
const home =
  'https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523/'
const asset = <K extends string>(name: K, file: string, sha: string, bytes: number): Asset<K> => ({
  name,
  sha,
  bytes,
  url: home + file,
  path: '/speech/' + sha + '.bin',
})
const cache = 'forma-clip-b32-v1'
export const pictureModel = [
  asset('vocab', 'vocab.json', '5047b556ce86ccaf6aa22b3ffccfc52d391ea4accdab9c2f2407da5b742d4363', 862328),
  asset('merges', 'merges.txt', '9fd691f7c8039210e0fced15865466c65820d09b63988b0174bfe25de299051a', 524619),
  asset(
    'text',
    'onnx/text_model_quantized.onnx',
    '73baab855d406190da9faa498cfedf65f15cf309f4cc7385b7b032e6d08e5c3a',
    64504507,
  ),
  asset(
    'pictures',
    'onnx/vision_model_q4f16.onnx',
    'd238c4e0afe798c47c5991a046b923c5bcbeed19c2d75d7c0db845ba73bb7b87',
    53267374,
  ),
]
export type PictureFiles = Record<(typeof pictureModel)[number]['name'], ArrayBuffer>
export const hasPictureModel = () => kept(cache, pictureModel)
export const getPictureModel = (signal: AbortSignal, status: Status) =>
  download(cache, pictureModel, signal, status)
