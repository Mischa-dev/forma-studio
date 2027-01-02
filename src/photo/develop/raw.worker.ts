import { camera, checkCamera } from './raw'
import type { DevelopInput } from './profile'

self.onmessage = ({ data }: MessageEvent<DevelopInput | { check: Blob }>) => {
  if ('check' in data) {
    void checkCamera(data.check).then(
      () => self.postMessage({ ok: true }),
      () => self.postMessage({ ok: false }),
    )
    return
  }
  void camera(data.file, data.small)
    .then((negative) => {
      self.postMessage(negative, { transfer: [negative.image.rgb.buffer] })
    })
    .catch((e: unknown) =>
      self.postMessage({ error: e instanceof Error ? e.message : 'Unsupported RAW file.' }),
    )
}
