import { type Doc } from '../suite/model'

export type Destination = {
  name: string
  /** Width over height of the finished movie. */
  shape: [number, number]
  /** The longest movie the app accepts, in seconds, and how people say it. */
  longest?: [number, string]
  /** Whether it also takes WebM, for browsers that cannot make MP4. */
  webm: boolean
  note: string
}
// Checked in December 2026 against YouTube's upload help and current size
// guides for TikTok and Instagram. The limits belong to the apps and can move.
export const destinations = {
  YouTube: { shape: [16, 9], webm: true, note: 'Wide, in the highest size your project supports.' },
  'YouTube Shorts': {
    shape: [9, 16],
    longest: [180, '3 minutes'],
    webm: true,
    note: 'Vertical. Up to 3 minutes counts as a Short.',
  },
  TikTok: {
    shape: [9, 16],
    longest: [600, '10 minutes'],
    webm: true,
    note: 'Vertical. Keep words away from the right edge and the bottom, where buttons sit.',
  },
  'Instagram Reel': {
    shape: [9, 16],
    longest: [1200, '20 minutes'],
    webm: false,
    note: 'Vertical. Keep words away from the bottom, where the caption sits.',
  },
  'Instagram post': {
    shape: [4, 5],
    longest: [1200, '20 minutes'],
    webm: false,
    note: 'Tall, for the feed.',
  },
  'Instagram Story': {
    shape: [9, 16],
    longest: [60, '60 seconds'],
    webm: false,
    note: 'Vertical. Instagram splits anything over 60 seconds.',
  },
} satisfies Record<string, Omit<Destination, 'name'>>
export type Place = keyof typeof destinations
export const places = Object.keys(destinations) as Place[]
/** Frame size, rate and quality for an app, from what the project holds. */
export function recipe(d: Pick<Doc, 'width' | 'height' | 'fps'>, place: Place) {
  const { shape } = destinations[place] as Omit<Destination, 'name'>,
    [x, y] = shape
  let width = 1080,
    height = Math.round((1080 * y) / x)
  let mbps = 12
  // These apps play between 23 and 60 frames a second.
  const fps = d.fps < 23 ? 30 : Math.min(60, d.fps),
    fast = fps > 30
  if (place === 'YouTube') {
    // YouTube's own advice for each size, at normal and high frame rates.
    const side = Math.min(d.width, d.height)
    const [h, normal, high] = side >= 2160 ? [2160, 40, 60] : side >= 1440 ? [1440, 16, 24] : [1080, 8, 12]
    height = h
    width = (h * 16) / 9
    mbps = fast ? high : normal
  } else if (fast) mbps = 16
  return { width, height, fps, mbps, reshape: Math.abs(d.width / d.height / (x / y) - 1) > 0.01 }
}
export const gifSizes = ['320', '480', '640', '800'] as const
export const gifRates = ['10', '20', '25'] as const
export const gifLimit = 60
