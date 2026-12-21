import { type Doc, type Item, type Keyframe, item, nano } from '../suite/model'

type Look = Partial<Item> & { text?: string }
type Make = (d: Doc) => { length: number; layers: [Item['type'], string, Look][] }
const key = (at: number, ease: Keyframe['ease'], values: Keyframe['values']): Keyframe => ({
  id: nano(),
  at,
  ease,
  values,
})
// Sizes follow the shorter side, so a title also suits a vertical movie.
const unit = (d: Doc) => Math.min(d.width, d.height) / 100
const middle = (d: Doc) => ({ x: d.width / 2, y: d.height / 2 })
const wide = (d: Doc) => Math.min(d.width * 0.88, unit(d) * 160)
export const titleLooks: Record<string, Make> = {
  Headline: (d) => ({
    length: 4,
    layers: [
      [
        'text',
        'Headline',
        {
          ...middle(d),
          w: wide(d),
          h: unit(d) * 48,
          text: 'YOUR HEADLINE',
          font: 'Anton',
          size: unit(d) * 19,
          leading: 1.1,
          titleReveal: 'Rise',
          transitionOut: 'fade',
          fadeOut: 0.4,
          shadow: unit(d),
          shadowY: unit(d) * 0.3,
        },
      ],
    ],
  }),
  'Lower third': (d) => {
    const u = unit(d),
      w = Math.min(d.width * 0.8, u * 78),
      left = d.width * 0.06,
      y = d.height * 0.82
    return {
      length: 5,
      layers: [
        [
          'shape',
          'Bar',
          {
            x: left + u * 0.5,
            y,
            w: u,
            h: u * 15,
            shape: 'box',
            color: '#ff8d64',
            transitionIn: 'wipe-down',
            fadeIn: 0.35,
            transitionOut: 'fade',
            fadeOut: 0.3,
          },
        ],
        [
          'text',
          'Name',
          {
            x: left + u * 3 + w / 2,
            y: y - u * 3,
            w,
            h: u * 9,
            text: 'Your name',
            align: 'left',
            font: 'Space Grotesk Variable',
            weight: 700,
            size: u * 6.6,
            titleReveal: 'Rise',
            transitionOut: 'fade',
            fadeOut: 0.3,
            shadow: u,
          },
        ],
        [
          'text',
          'Role',
          {
            x: left + u * 3 + w / 2,
            y: y + u * 4.2,
            w,
            h: u * 6,
            text: 'What you do',
            align: 'left',
            size: u * 3.8,
            color: '#e4e6ee',
            titleReveal: 'Fade',
            transitionOut: 'fade',
            fadeOut: 0.3,
            shadow: u,
          },
        ],
      ],
    }
  },
  Typewriter: (d) => ({
    length: 5,
    layers: [
      [
        'text',
        'Typewriter',
        {
          ...middle(d),
          w: wide(d),
          h: unit(d) * 34,
          text: 'It started on an ordinary day.',
          font: 'IBM Plex Mono',
          size: unit(d) * 7,
          leading: 1.4,
          titleReveal: 'Letters',
          transitionOut: 'fade',
          fadeOut: 0.4,
          shadow: unit(d),
        },
      ],
    ],
  }),
  Pop: (d) => ({
    length: 3,
    layers: [
      [
        'text',
        'Pop',
        {
          ...middle(d),
          w: wide(d),
          h: unit(d) * 44,
          text: 'WAIT FOR IT',
          weight: 900,
          size: unit(d) * 15,
          color: '#fff04d',
          outline: unit(d) * 1.6,
          strokeColor: '#17141f',
          titleReveal: 'Pop',
          transitionOut: 'zoom',
          fadeOut: 0.25,
        },
      ],
    ],
  }),
  Neon: (d) => ({
    length: 4,
    layers: [
      [
        'text',
        'Neon',
        {
          ...middle(d),
          w: wide(d),
          h: unit(d) * 40,
          text: 'Tonight',
          font: 'Space Grotesk Variable',
          weight: 500,
          size: unit(d) * 17,
          color: '#ffd9f4',
          shadow: unit(d) * 4,
          shadowColor: '#ff2fb3',
          transitionIn: 'glitch',
          fadeIn: 0.5,
          transitionOut: 'fade',
          fadeOut: 0.4,
          effects: [{ type: 'glow', amount: 0.8 }],
        },
      ],
    ],
  }),
  Chapter: (d) => {
    const u = unit(d)
    return {
      length: 4,
      layers: [
        [
          'text',
          'Number',
          {
            ...middle(d),
            y: d.height / 2 - u * 13,
            w: wide(d),
            h: u * 12,
            text: 'CHAPTER ONE',
            size: u * 4,
            weight: 600,
            tracking: u * 1.2,
            color: '#ffcf9e',
            titleReveal: 'Fade',
            transitionOut: 'fade',
            fadeOut: 0.5,
            shadow: u,
          },
        ],
        [
          'shape',
          'Line',
          {
            ...middle(d),
            y: d.height / 2 - u * 6,
            w: u * 26,
            h: u * 0.35,
            shape: 'box',
            color: '#ffcf9e',
            transitionIn: 'doors',
            fadeIn: 0.9,
            transitionOut: 'fade',
            fadeOut: 0.5,
          },
        ],
        [
          'text',
          'Title',
          {
            ...middle(d),
            y: d.height / 2 + u * 6,
            w: wide(d),
            h: u * 22,
            text: 'The beginning',
            font: 'Bodoni Moda Variable',
            size: u * 13,
            titleReveal: 'Rise',
            transitionOut: 'fade',
            fadeOut: 0.5,
            shadow: u,
          },
        ],
      ],
    }
  },
  Quote: (d) => ({
    length: 5,
    layers: [
      [
        'text',
        'Quote',
        {
          ...middle(d),
          w: wide(d),
          h: unit(d) * 48,
          text: '“Something worth\nremembering.”',
          font: 'Bodoni Moda Variable',
          italic: true,
          size: unit(d) * 10,
          leading: 1.25,
          titleReveal: 'Fade',
          transitionOut: 'fade',
          fadeOut: 0.6,
          shadow: unit(d),
        },
      ],
    ],
  }),
  Place: (d) => {
    const u = unit(d),
      w = u * 50
    return {
      length: 4,
      layers: [
        [
          'text',
          'Place',
          {
            x: d.width * 0.06 + w / 2,
            y: d.height * 0.1,
            w,
            h: u * 8,
            text: 'Lisbon, Portugal',
            align: 'left',
            weight: 650,
            size: u * 5.2,
            titleReveal: 'Drop',
            transitionOut: 'slide-left',
            fadeOut: 0.35,
            shadow: u,
          },
        ],
        [
          'text',
          'Date',
          {
            x: d.width * 0.06 + w / 2,
            y: d.height * 0.1 + u * 6,
            w,
            h: u * 5,
            text: 'Summer',
            align: 'left',
            font: 'IBM Plex Mono',
            size: u * 3.3,
            color: '#d9dce6',
            titleReveal: 'Fade',
            transitionOut: 'slide-left',
            fadeOut: 0.35,
            shadow: u,
          },
        ],
      ],
    }
  },
  Label: (d) => {
    const u = unit(d)
    return {
      length: 3,
      layers: [
        [
          'text',
          'Label',
          {
            ...middle(d),
            y: d.height * 0.76,
            w: u * 62,
            h: u * 13,
            text: 'Say it in a few words',
            weight: 700,
            size: u * 5.4,
            color: '#17141f',
            textBox: '#ffffff',
            radius: u * 3,
            transitionIn: 'drop',
            fadeIn: 0.3,
            transitionOut: 'zoom',
            fadeOut: 0.2,
          },
        ],
      ],
    }
  },
  Stamp: (d) => ({
    length: 2.5,
    layers: [
      [
        'text',
        'Stamp',
        {
          ...middle(d),
          w: wide(d),
          h: unit(d) * 42,
          text: 'BOOM',
          font: 'Anton',
          size: unit(d) * 32,
          color: '#ff4d4d',
          effects: [{ type: 'shake', amount: 0.35 }],
          transitionOut: 'fade',
          fadeOut: 0.3,
          shadow: unit(d) * 1.5,
          keys: [key(0, 'in', { scale: 2.6, opacity: 0 }), key(0.18, 'linear', { scale: 1, opacity: 1 })],
        },
      ],
    ],
  }),
  Broken: (d) => ({
    length: 3,
    layers: [
      [
        'text',
        'Broken',
        {
          ...middle(d),
          w: wide(d),
          h: unit(d) * 40,
          text: 'SIGNAL LOST',
          font: 'Space Grotesk Variable',
          weight: 700,
          size: unit(d) * 13,
          transitionIn: 'glitch',
          fadeIn: 0.4,
          transitionOut: 'glitch',
          fadeOut: 0.4,
          effects: [{ type: 'glitch', amount: 0.6 }],
        },
      ],
    ],
  }),
  Credits: (d) => {
    const u = unit(d),
      text = 'Directed by\nYour name\n\nMusic\nYour name\n\nWith thanks to\nEveryone who helped',
      h = u * 80
    return {
      length: 12,
      layers: [
        [
          'text',
          'Credits',
          {
            x: d.width / 2,
            y: d.height / 2,
            w: wide(d),
            h,
            text,
            size: u * 5.4,
            leading: 1.6,
            keys: [key(0, 'linear', { y: d.height + h / 2 }), key(12, 'linear', { y: -h / 2 })],
          },
        ],
      ],
    }
  },
}
export function makeTitle(d: Doc, name: string, start: number, lane: string) {
  const { layers, length } = titleLooks[name](d)
  const group = layers.length > 1 ? nano() : undefined
  return layers.map(([type, title, look]) =>
    item(type, title, {
      ...look,
      start,
      lane,
      duration: length,
      ...(group ? { group, groupName: name } : {}),
    }),
  )
}
