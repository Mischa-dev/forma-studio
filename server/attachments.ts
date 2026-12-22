import { mediaSchema, type Channels } from '../src/sdk/media'
type Provider = { provider: string; model: string; id: string }
export function capabilities(p: Provider): Channels {
  const listed = (key: string) =>
    process.env[key]
      ?.split(',')
      .map((s) => s.trim())
      .includes(p.id)
  const vision =
    p.provider === 'Anthropic'
      ? /^claude-(3|sonnet|haiku|opus|fable|mythos)/.test(p.model)
      : p.provider === 'OpenAI' &&
        /^(gpt-4o|gpt-4\.1|gpt-5|o3|o4-mini)/.test(p.model) &&
        !/audio|transcribe|tts/.test(p.model)
  return {
    image: !!(vision || listed('FORMA_IMAGE_MODELS')),
    audio:
      p.provider !== 'Anthropic' &&
      !!(
        (p.provider === 'OpenAI' && /^(gpt-audio|gpt-4o(-mini)?-audio)/.test(p.model)) ||
        listed('FORMA_AUDIO_MODELS')
      ),
  }
}
export function content(p: Provider, text: string, input: unknown) {
  const media = mediaSchema.parse(input ?? [])
  if (!media.length) return text
  const caps = capabilities(p)
  const parts: object[] = [{ type: 'text', text }]
  for (const { kind, data, label } of media) {
    const bytes = Buffer.from(data, 'base64')
    if (!caps[kind] || bytes.toString('base64') !== data) throw Error('Unsupported attachment')
    parts.push({ type: 'text', text: label })
    if (kind === 'image') {
      if (bytes.readUInt16BE(0) !== 0xffd8) throw Error('Expected JPEG')
      parts.push(
        p.provider === 'Anthropic'
          ? { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } }
          : { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + data } },
      )
    } else {
      if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE')
        throw Error('Expected WAV')
      parts.push({ type: 'input_audio', input_audio: { data, format: 'wav' } })
    }
  }
  return parts
}
