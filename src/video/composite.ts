import { type Doc, type Item, clamp, timecode } from '../suite/model'
import { type Spectrum } from '../suite/analysis'
import { type Painter, type Ctx, type Image } from '../suite/render'
import { local, stack, tween, ease } from './timeline'
const tau = 2 * Math.PI
function signal(ctx: Ctx, i: Item, d: Doc, t: number, a: Spectrum | undefined) {
  const { w, h } = i,
    r = Math.min(w, h),
    n = Math.max(1, Math.floor(i.density || 52))
  const k = i.intensity ?? 1,
    energy = (a?.energy || 0) * k
  const beat = ((local(i, t) * d.bpm) / 60) * (i.rate ?? 1)
  const band = (j: number) =>
    a ? Math.min(1, a.bands[Math.min(a.bands.length - 1, Math.floor((j / n) * a.bands.length))] * k) : 0
  ctx.fillStyle = ctx.strokeStyle = i.color
  ctx.lineWidth = i.outline || Math.max(1, r * 0.022)
  ctx.lineJoin = ctx.lineCap = 'round'
  if (i.motion === 'timecode' || i.motion === 'countdown') {
    const value =
      i.motion === 'timecode'
        ? timecode(t, d.fps)
        : String(Math.ceil(i.duration - local(i, t))).padStart(2, '0')
    ctx.font = '500 ' + Math.min(h * 0.88, (w / value.length) * 1.54) + 'px "IBM Plex Mono"'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(value, w / 2, h / 2)
  } else if (i.motion === 'spectrum' || i.motion === 'bars') {
    const step = w / n
    for (let j = 0; j < n; j++) {
      const height =
        h *
        Math.min(
          1,
          0.035 +
            band(j) * 0.96 +
            (i.motion === 'bars' ? 0.25 + 0.19 * Math.sin((j / n) * 14 + beat * 2) : 0),
        )
      ctx.beginPath()
      ctx.roundRect(
        j * step + 0.12 * step,
        i.motion === 'bars' ? h / 2 - height / 2 : h - height,
        0.76 * step,
        height,
        Math.min(0.32 * step, 4),
      )
      ctx.fill()
    }
  } else if (i.motion === 'wave' || i.motion === 'ribbon') {
    for (let j = 0; j < (i.motion === 'wave' ? 1 : Math.min(n, 80)); j++) {
      ctx.beginPath()
      for (let x = 0; x <= 420; x++) {
        const u = x / 420
        const level = a?.samples[Math.floor(u * (a.samples.length - 1))] || 0
        const v =
          i.motion === 'wave'
            ? level * k
            : Math.sin(u * tau * 2 + j * 0.043 + beat) * Math.sin(Math.PI * u) * (0.66 + 0.21 * energy) +
              Math.sin(beat * 2.3 + u * tau * 3.1 + j * 0.14) * 0.23
        ctx.lineTo(w * u, h * 0.5 + clamp(v, -1, 1) * h * 0.48)
      }
      ctx.stroke()
    }
  } else if (i.motion === 'particles') {
    const noise = (a: number) => {
      const v = Math.sin(a * 7167 + 991.4) * 11483.213
      return v - Math.floor(v)
    }
    for (let j = 0; j < n; j++) {
      const x = w * noise(j + 7) + w * 0.04 * Math.sin(beat * 0.6 + j)
      const y = h * ((((noise(j * 31 + 3) - beat * 0.022 * (0.4 + noise(j * 19))) % 1) + 1) % 1)
      ctx.beginPath()
      ctx.arc(x, y, r * (0.001 + 0.009 * noise(j * 513)) * (1 + energy), 0, tau)
      ctx.fill()
    }
  } else {
    ctx.translate(w / 2, h / 2)
    ctx.rotate(beat * 0.14)
    if (i.motion === 'orbit') {
      for (let j = 0; j < Math.min(n, 160); j++) {
        ctx.rotate(tau / n)
        ctx.beginPath()
        ctx.ellipse(
          0,
          0,
          r * (0.365 + Math.min(0.11, energy * 0.07)),
          r * (0.14 + 0.16 * Math.sin((j / n) * Math.PI + beat * 0.2) ** 2),
          0,
          0,
          tau,
        )
        ctx.stroke()
      }
    } else {
      const radius = r * (0.22 + 0.12 * Math.min(1, energy))
      ctx.beginPath()
      ctx.arc(0, 0, radius, 0, tau)
      ctx.stroke()
      for (let j = 0; j < n; j++) {
        ctx.rotate(tau / n)
        ctx.beginPath()
        ctx.moveTo(0, radius + 0.035 * r)
        ctx.lineTo(0, Math.min(0.49 * r, radius + (0.05 + band(j) * 0.18) * r))
        ctx.stroke()
      }
    }
  }
}
export function transition(ctx: Ctx, d: Doc, i: Item, t: number) {
  const pos = local(i, t)
  for (const side of ['in', 'out'] as const) {
    const input = side === 'in'
    const name = input ? i.transitionIn : i.transitionOut
    const length = input ? i.fadeIn : i.fadeOut
    if (!name || name === 'none' || !length) continue
    const amount = ease((input ? pos : i.duration - pos) / length, 'smooth')
    if (amount >= 1) continue
    const dir = input ? 1 : -1
    if (name === 'fade') ctx.globalAlpha *= amount
    if (name === 'slide') ctx.translate(dir * (amount - 1) * d.width, 0)
    if (name === 'rise') {
      ctx.translate(0, dir * (1 - amount) * i.h * 0.67)
      ctx.globalAlpha *= amount
    }
    if (name === 'zoom') {
      const scale = 0.6 + 0.4 * amount
      ctx.globalAlpha *= amount
      ctx.translate(i.x, i.y)
      ctx.scale(scale, scale)
      ctx.translate(-i.x, -i.y)
    }
    if (name === 'blur') {
      ctx.globalAlpha *= amount
      ctx.filter = 'blur(' + (1 - amount) * 18 + 'px)'
    }
    if (name === 'doors' || name === 'blinds') {
      ctx.beginPath()
      if (name === 'doors') ctx.rect((d.width * (1 - amount)) / 2, 0, d.width * amount, d.height)
      else
        for (let row = 0; row < 12; row++)
          ctx.rect(0, (row * d.height) / 12, d.width, (d.height * amount) / 12)
      ctx.clip()
    }
    if (name === 'wipe' || name === 'iris') {
      ctx.beginPath()
      if (name === 'wipe') ctx.rect(input ? 0 : (1 - amount) * d.width, 0, d.width * amount, d.height)
      else ctx.arc(d.width / 2, d.height / 2, (Math.hypot(d.width, d.height) * amount) / 2, 0, tau)
      ctx.clip()
    }
  }
}
export function reveal(i: Item, t: number) {
  if (i.type !== 'text' || !i.text || !i.titleReveal) return i
  const part = clamp(local(i, t) / (i.duration * 0.8), 0, 1)
  if (part >= 1) return i
  const units =
    i.titleReveal === 'Words'
      ? i.text.match(/\s*\S+/gu) || []
      : Array.from(
          new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(i.text),
          (v) => v.segment,
        )
  return { ...i, text: units.slice(0, Math.ceil(units.length * part)).join('') }
}
export function movieFrame(
  painter: Painter,
  d: Doc,
  t: number,
  media: Map<string, Image>,
  target: HTMLCanvasElement,
  a?: Spectrum,
  preview = false,
) {
  const items = stack(d, t).map((i) => reveal(tween(i, t), t))
  return painter.render(d, {
    items,
    target,
    media,
    time: t,
    width: target.width,
    height: target.height,
    preview,
    transform: (ctx, i) => transition(ctx, d, i, t),
    special: (ctx, i) => {
      if (i.type === 'motion') signal(ctx, i, d, t, a)
    },
  })
}
