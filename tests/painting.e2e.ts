import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'

// A brush move only repaints the pixels it touched. Whatever is painted, undone
// or masked, the screen must match drawing the same document from scratch.
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const bundle = await build({
  stdin: {
    contents: `
      export { Painter } from './src/suite/render'
      export { item, emptyDoc } from './src/suite/model'
      export { brushes, strokeOf } from './src/photo/brushes'
      export { canvas, draw } from './src/suite/media'`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'forma',
  target: 'es2022',
})
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
})
const page = await browser.newPage()
await page.addInitScript('globalThis.__name = (f) => f')
try {
  await page.goto(url + '/?photo&new')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const results = await page.evaluate(() => {
    const { Painter, item, canvas, draw, brushes, strokeOf } = (globalThis as any).forma
    const W = 640,
      H = 420
    let seed = 11
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const picture = canvas(320, 210),
      cover = canvas(320, 210)
    const fill = (c: HTMLCanvasElement, alpha: boolean) => {
      const x = draw(c)
      const g = x.createLinearGradient(0, 0, 320, 210)
      g.addColorStop(0, alpha ? '#fff0' : '#2266aa')
      g.addColorStop(1, alpha ? '#ffff' : '#ffcc88')
      x.fillStyle = g
      x.fillRect(0, 0, 320, 210)
    }
    fill(picture, false)
    fill(cover, true)
    const images = new Map([
      ['photo', picture],
      ['cover', cover],
    ])
    const full = { x: W / 2, y: H / 2, w: W, h: H }
    const draws = (more = {}) => item('draw', 'Paint', { ...full, strokes: [], ...more })
    const photo = (more = {}) => item('image', 'Photo', { ...full, source: 'photo', ...more })
    const tilted = { x: 300, y: 220, w: 420, h: 300, rotation: 17, scale: 1.1 }
    const adjust = (grade: object, more = {}) => item('adjust', 'Tone', { ...full, grade, ...more })
    const box = item('shape', 'Box', {
      x: 320,
      y: 210,
      w: 300,
      h: 220,
      color: '#44aa88',
      shape: 'ellipse',
    })
    const P = ['paint', 'paint', 'erase', 'clone'],
      M = ['hide', 'show']
    const cases: Record<string, { items: any[]; at: number; modes: string[]; textured?: boolean }> = {
      'paint layer': {
        items: [draws()],
        at: 0,
        modes: ['paint', 'paint', 'erase'],
      },
      'on a photo with clones': { items: [photo()], at: 0, modes: P },
      'tilted, flipped, shadowed': {
        items: [
          photo(),
          draws({
            ...tilted,
            flipX: true,
            shadow: 14,
            shadowX: 12,
            shadowY: -6,
          }),
        ],
        at: 1,
        modes: ['paint', 'erase'],
      },
      'under other layers': {
        items: [photo(), draws(), { ...box, blend: 'multiply', opacity: 0.6 }, draws({ opacity: 0.5 })],
        at: 1,
        modes: ['paint'],
      },
      'graded and sharpened': {
        items: [photo({ grade: { exposure: 0.4, sharpen: 40, split: 3 } })],
        at: 0,
        modes: [...P, ...M],
      },
      'colors split the other way': {
        items: [photo({ grade: { split: -12 } })],
        at: 0,
        modes: [...P, ...M],
      },
      'grain, vignette and blur': {
        items: [photo({ grade: { grain: 20, vignette: 30, blur: 2 } })],
        at: 0,
        modes: ['paint', ...M],
      },
      'feathered mask': {
        items: [draws({ strokes: [] }), photo({ maskSource: 'cover', maskFeather: 6, maskDensity: 0.7 })],
        at: 1,
        modes: [...M, 'paint'],
      },
      'inverted mask': {
        items: [draws(), photo({ maskInverted: true, maskDensity: 0.5 })],
        at: 1,
        modes: M,
      },
      'mask on an adjustment': {
        items: [photo(), adjust({ exposure: 0.8, mono: 100 }, { opacity: 0.7, maskFeather: 3 })],
        at: 1,
        modes: M,
      },
      'below adjustments': {
        items: [
          photo(),
          draws(),
          adjust({ contrast: 30 }, { maskSource: 'cover' }),
          adjust({ saturation: -40 }),
        ],
        at: 1,
        modes: ['paint', 'erase'],
      },
      'below a vignette': {
        items: [photo(), draws(), adjust({ vignette: 40, grain: 10 })],
        at: 1,
        modes: ['paint'],
      },
      'clipping base': {
        items: [photo(), draws(), photo({ clipBelow: true, opacity: 0.8 })],
        at: 1,
        modes: ['paint', 'erase'],
      },
      'clipped to a shape': {
        items: [box, draws({ clipBelow: true })],
        at: 1,
        modes: ['paint'],
      },
      text: {
        items: [
          item('text', 'Title', {
            ...full,
            text: 'Forma',
            size: 120,
            color: '#ffffff',
          }),
        ],
        at: 0,
        modes: ['erase', ...M],
      },
      'textured brushes': { items: [draws()], at: 0, modes: ['paint', 'paint', 'erase'], textured: true },
      'textured on a tilted layer': { items: [photo(), draws(tilted)], at: 1, modes: ['paint', 'erase', ...M], textured: true },
      'textured under a grade': {
        items: [photo({ grade: { exposure: 0.4, sharpen: 40 } }), adjust({ contrast: 30 })],
        at: 0,
        modes: [...P, ...M],
        textured: true,
      },
    }
    const report: {
      name: string
      worst: number
      partial: number
      frames: number
    }[] = []
    for (const [name, c] of Object.entries(cases)) {
      const media = { images }
      const painter = new Painter(media),
        target = canvas()
      let doc = {
        width: W,
        height: H,
        background: 'transparent',
        items: c.items,
      }
      const past: any[] = [],
        future: any[] = []
      let worst = 0,
        partial = 0,
        frames = 0
      const options = { width: 512, height: 336, preview: true }
      const frame = (first = false) => {
        const clip = CanvasRenderingContext2D.prototype.rect
        let small = false
        CanvasRenderingContext2D.prototype.rect = function (x, y, w, h) {
          if (this.canvas === target && w * h < 512 * 336 * 0.9) small = true
          clip.call(this, x, y, w, h)
        }
        painter.render(doc, { ...options, target, partial: !first })
        CanvasRenderingContext2D.prototype.rect = clip
        frames++
        if (small) partial++
        const a = draw(target).getImageData(0, 0, 512, 336).data
        const b = draw(new Painter(media).render(doc, options)).getImageData(0, 0, 512, 336).data
        // The browser smooths a hard edge slightly differently when it only draws
        // part of it, so compare small blocks instead of single edge pixels.
        const sums = new Float32Array(64 * 42 * 4)
        for (let j = 0; j < a.length; j += 4) {
          const block = (((j >> 2) % 512) >> 3) + (((j >> 2) / 512) >> 3) * 64
          const u = a[j + 3],
            v = b[j + 3]
          sums[block * 4 + 3] += u - v
          for (let k = 0; k < 3; k++) sums[block * 4 + k] += (a[j + k] * u - b[j + k] * v) / 255
        }
        for (const v of sums) worst = Math.max(worst, Math.abs(v) / 64)
      }
      const put = (strokes: any[]) =>
        (doc = {
          ...doc,
          items: doc.items.map((i, n) => (n === c.at ? { ...i, strokes } : i)),
        })
      frame(true)
      for (let n = 0; n < 34; n++) {
        const before = doc.items[c.at].strokes || []
        past.push(doc)
        future.length = 0
        let x = rnd() * W,
          y = rnd() * H
        const pen = n % 3 === 0,
          mode = c.modes[Math.floor(rnd() * c.modes.length)]
        const stroke = {
          id: name + n,
          mode,
          color:
            '#' +
            Math.floor(rnd() * 0xffffff)
              .toString(16)
              .padStart(6, '0'),
          size: 8 + rnd() * 40,
          softness: n % 2 ? rnd() : 0,
          opacity: 0.4 + rnd() * 0.6,
          points: [] as any[],
          ...(c.textured ? { ...strokeOf(brushes[n % brushes.length]), size: 8 + rnd() * 60 } : {}),
          ...(mode === 'clone' ? { offsetX: 40, offsetY: -25 } : {}),
        }
        const moves = n < 6 ? 7 : 2
        for (let m = 0; m < moves; m++) {
          for (let k = 0; k < 4; k++) {
            x += (rnd() - 0.4) * 24
            y += (rnd() - 0.5) * 24
            stroke.points.push({ x, y, p: pen ? rnd() : undefined, ...(pen && c.textured ? { t: rnd(), a: rnd() * 6 - 3 } : {}) })
          }
          put([...before, { ...stroke, points: stroke.points.slice() }])
          frame()
        }
        if (n % 7 === 6)
          for (let k = 0; k < 3; k++) {
            future.push(doc)
            doc = past.pop()
            frame()
          }
        if (n % 14 === 13) {
          past.push(doc)
          doc = future.pop()
          frame()
        }
      }
      // Undo everything, past the point where earlier strokes are kept.
      while (past.length) {
        doc = past.pop()
        frame()
      }
      report.push({ name, worst: +worst.toFixed(2), partial, frames })
    }
    return report
  })
  for (const r of results)
    console.log(r.name.padEnd(28), 'difference', r.worst, '· partial', r.partial + '/' + r.frames)
  for (const r of results) assert.ok(r.worst <= 5, r.name + ' differs by ' + r.worst)
  for (const r of results)
    if (!/grain|vignette/.test(r.name)) assert.ok(r.partial > r.frames * 0.6, r.name + ' redraws everything')
  console.log('PASS · Painting, undo, masks and blending match a full redraw.')
} finally {
  await browser.close()
}
