import {
  Conversion,
  Output,
  StreamTarget,
  WebMOutputFormat,
  Mp4OutputFormat,
  canEncodeAudio,
  canEncodeVideo,
  type VideoCodec,
} from 'mediabunny'
import {
  proxyFingerprint,
  proxyBudget,
  maxProxyBytes,
  PreviewTarget,
  type ProxyReport,
  type ProxyTask,
  type PreviewVideo,
} from './proxyData'
import { inputFile } from './source'

const report = (event: ProxyReport) => self.postMessage(event)
async function make({ data, limit, src }: ProxyTask): Promise<PreviewVideo> {
  const input = inputFile(data)
  try {
    if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined')
      throw Error('Proxy video needs WebCodecs on HTTPS or localhost.')
    const video = await input.getPrimaryVideoTrack(),
      sound = await input.getPrimaryAudioTrack()
    if (!video || !(await video.canDecode()))
      throw Error(
        'This browser cannot decode the source. Continue with the original or try a different format.',
      )
    if (await video.canBeTransparent())
      throw Error('Keep the original for this clip to preserve transparent pixels.')
    const { width, height, bitrate, bytes } = proxyBudget(src, limit)
    if (bytes > maxProxyBytes) throw Error('The estimated proxy is over 512 MB. Choose a smaller size.')
    const config = { width, height, bitrate }
    let codec: VideoCodec | undefined
    for (const candidate of ['vp8', 'vp9', 'avc'] as const) {
      if (await canEncodeVideo(candidate, config)) {
        codec = candidate
        break
      }
    }
    if (!codec) throw Error('No supported proxy encoder on this device.')
    const mp4 = codec === 'avc'
    const audioCodec = mp4 ? 'aac' : 'opus'
    if (
      sound &&
      (await sound.getCodec()) !== audioCodec &&
      (!(await sound.canDecode()) ||
        !(await canEncodeAudio(audioCodec, { sampleRate: 48000, numberOfChannels: 2 })))
    )
      throw Error('The audio in this clip needs the original for playback.')
    const writer = new PreviewTarget()
    const target = new StreamTarget(new WritableStream({ write: (part) => writer.write(part) }), {
      chunked: true,
      chunkSize: 2 * 1024 ** 2,
    })
    const output = new Output({
      format: mp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(),
      target,
    })
    const conversion = await Conversion.init({
      input,
      output,
      tracks: 'primary',
      video: {
        ...config,
        codec,
        forceTranscode: true,
        keyFrameInterval: 0.375,
        fit: 'fill',
        allowTransformationMetadata: false,
      },
      audio: { codec: audioCodec, bitrate: 128000, sampleRate: 48000, numberOfChannels: 2 },
    })
    if (
      !conversion.isValid ||
      !conversion.utilizedTracks.includes(video) ||
      (sound && !conversion.utilizedTracks.includes(sound))
    )
      throw Error('This clip cannot be converted with sound. Use the original for playback.')
    let last = 0
    conversion.onProgress = (n) => {
      if (n - last >= 0.005 && n < 1) {
        report({ progress: n })
        last = n
      }
    }
    await conversion.execute()
    const blob = writer.file(mp4 ? 'video/mp4' : 'video/webm')
    if (!blob.size) throw Error('No frames could be converted.')
    return {
      blob,
      width,
      height,
      codec: mp4 ? 'H.264' : codec.toUpperCase(),
      audio: !!sound,
      created: Date.now(),
      fingerprint: proxyFingerprint(src),
    }
  } finally {
    input.dispose()
  }
}
self.onmessage = (e: MessageEvent<ProxyTask>) => {
  void make(e.data)
    .then((video) => report({ video }))
    .catch((err) => report({ error: err instanceof Error ? err.message : 'Could not make proxy.' }))
}
