import type { Process, Region, Repair, Channel } from './model'
import { nano } from '../suite/model'
type Param = [string, number, number, number, string]
export const controls: Record<Process, { note: string; amount?: Param; sensitivity?: Param }> = {
  Gain: {
    note: 'Drag across a sound in the spectrum to cut or boost it. Select all frequencies for a volume change.',
    amount: ['Gain', -96, 18, -18, 'dB'],
  },
  Denoise: {
    note: 'Select room tone and learn it, or leave the print on Auto to estimate the background.',
    amount: ['Reduction', 0, 48, 14, 'dB'],
    sensitivity: ['Sensitivity', -15, 15, 3, 'dB'],
  },
  Heal: {
    note: 'Use the sound just before and after a selection to reduce a short interruption.',
    amount: ['Strength', 0, 100, 92, '%'],
  },
  'De-click': {
    note: 'Interpolate brief digital spikes and mouth clicks. Check Difference to protect sharp drum hits.',
    amount: ['Strength', 0, 100, 100, '%'],
    sensitivity: ['Sensitivity', 0, 100, 67, '%'],
  },
  'De-hum': {
    note: 'Reduce electrical buzz at the fundamental and nine harmonics. Try 50 or 60 Hz.',
    amount: ['Reduction', 0, 60, 32, 'dB'],
    sensitivity: ['Mains', 40, 72, 60, 'Hz'],
  },
  'De-ess': {
    note: 'Tame loud S and T sounds in the selected frequency band.',
    amount: ['Reduction', 0, 24, 7, 'dB'],
    sensitivity: ['Threshold', -72, 0, -29, 'dB'],
  },
  Rumble: {
    note: 'Soften low-end movement, handling noise and microphone vibration.',
    amount: ['Reduction', 0, 72, 36, 'dB'],
    sensitivity: ['Cutoff', 30, 350, 85, 'Hz'],
  },
  Normalize: {
    note: 'Set a peak level without compressing the selection. Stereo channels retain their relative levels.',
    amount: ['Peak', -24, 0, -1, 'dB'],
  },
  'DC offset': { note: 'Recenter the waveform by subtracting its average sample value.' },
  'Fade in': {
    note: 'From silence to the current level. Use 1 for a linear curve.',
    amount: ['Curve', 0.1, 4, 1, '×'],
  },
  'Fade out': {
    note: 'From the current level to silence. Use 1 for a linear curve.',
    amount: ['Curve', 0.1, 4, 1, '×'],
  },
  Tonal: {
    note: 'Keep sustained sounds in the selected time range. Difference previews the attacks. This local spectral split does not identify individual voices.',
    amount: ['Strength', 0, 100, 100, '%'],
  },
  Transients: {
    note: 'Keep short attacks, such as percussion. Difference previews the sustained part. Export both at 100% from the same unedited range for a complementary pair.',
    amount: ['Strength', 0, 100, 100, '%'],
  },
  Invert: { note: 'Flip the polarity of the selected channels. Useful for phase alignment.' },
}
export const labels: Record<Process, string> = {
  Gain: 'Spectral gain',
  Heal: 'Spectral heal',
  Denoise: 'Noise reduction',
  'De-click': 'De-click',
  'De-hum': 'De-hum',
  'De-ess': 'De-ess',
  Rumble: 'Remove rumble',
  Normalize: 'Normalize',
  'DC offset': 'Remove DC offset',
  'Fade in': 'Fade in',
  'Fade out': 'Fade out',
  Invert: 'Invert polarity',
  Tonal: 'Separate · sustained',
  Transients: 'Separate · attacks',
}
export function processPreset(
  kind: Process,
  r: Region,
  channel: Channel,
  max: number,
  print?: [number, number],
): Repair {
  const config = controls[kind]
  const band = ['Gain', 'Heal', 'Denoise'].includes(kind)
  const [low, high] =
    kind === 'De-ess' ? [Math.min(max * 0.62, 4800), Math.min(max, 11900)] : band ? [r.low, r.high] : [0, max]
  return {
    ...r,
    id: nano(),
    kind,
    channel,
    amount: config.amount?.[3] || 0,
    sensitivity: config.sensitivity?.[3] || 0,
    edge: ['Fade in', 'Fade out', 'Tonal', 'Transients'].includes(kind) ? 0 : 8,
    low,
    high,
    profile: kind === 'Denoise' ? print : undefined,
  }
}
export const hz = (n: number) => (n >= 1000 ? (n / 1000).toFixed(n % 1000 ? 1 : 0) + 'k' : Math.round(n) + '')
export const short = (n: number) => (n < 1 ? Math.round(n * 1000) + ' ms' : n.toFixed(n > 20 ? 1 : 2) + ' s')
