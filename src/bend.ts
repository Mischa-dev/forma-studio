// Link each voice to its strip's pitch signal. Live playing has a
// separate wheel so a rehearsal cannot bend already recorded notes.
const signals = new WeakMap<AudioNode, ConstantSourceNode>()
export function bendSignal(output: AudioNode) {
  let value = signals.get(output)
  if (!value) {
    value = output.context.createConstantSource()
    value.offset.value = 0
    value.start()
    signals.set(output, value)
  }
  return value
}
export function linkBend(output: AudioNode, voice: OscillatorNode | AudioBufferSourceNode) {
  const bus = signals.get(output)
  if (!bus) return
  bus.connect(voice.detune)
  voice.addEventListener(
    'ended',
    () => {
      if (signals.get(output) === bus) bus.disconnect(voice.detune)
    },
    { once: true },
  )
}
export function releaseBend(output: AudioNode) {
  const bus = signals.get(output)
  if (bus) {
    signals.delete(output)
    bus.stop()
    bus.disconnect()
  }
}
/** Whether anything has needed this strip's pitch signal yet. */
export const peekBend = (output: AudioNode) => signals.has(output)
