import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { initializeCanvas, readPsd, writePsd, type Layer } from 'ag-psd'

// Saves Photoshop files with adjustments, groups and clipped layers, and checks
// that they stay separate layers and still look the same. Set PSD_OUT to a
// folder to keep the files, with the picture each one should show, so another
// program can check them too.
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const keep = process.env.PSD_OUT
const bundle = await build({
  stdin: {
    contents: `
      export { Painter } from './src/suite/render'
      export { item, blank } from './src/suite/model'
      export { canvas, draw, Resources } from './src/suite/media'
      export { Files } from './src/suite/storage'
      export { looks } from './src/suite/grade'
      export { paperOf, setPaper } from './src/suite/paper'
      export { writeLayers, readLayers, psdSummary } from './src/photo/psd'`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'forma',
  target: 'es2022',
  external: ['node:*'],
  loader: { '.woff2': 'empty', '.woff': 'empty' },
})
initializeCanvas(
  () => {
    throw Error('Unexpected canvas')
  },
  (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }) as ImageData,
)
const pixels = (width: number, height: number, color: number[]) => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let j = 0; j < data.length; j += 4) data.set(color, j)
  return { width, height, data } as ImageData
}
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1400, height: 940 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(14000)
await page.addInitScript('globalThis.__name = (f) => f')
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()

/** A Photoshop file whose groups and adjustments should come back as they were. */
const white = (w: number, h: number) => pixels(w, h, [255, 255, 255, 255])
const original = Buffer.from(
  writePsd({
    width: 300,
    height: 200,
    imageData: pixels(300, 200, [0, 0, 0, 255]),
    children: [
      { name: 'Base', left: 0, top: 0, imageData: pixels(300, 200, [180, 120, 60, 255]) },
      {
        name: 'Faint',
        blendMode: 'normal',
        opacity: 0.5,
        children: [
          { name: 'Red', left: 20, top: 20, imageData: pixels(60, 60, [255, 0, 0, 255]) },
          { name: 'Green', left: 50, top: 50, imageData: pixels(60, 60, [90, 200, 40, 255]) },
        ],
      },
      {
        name: 'Masked',
        blendMode: 'multiply',
        mask: { left: 150, top: 20, right: 180, bottom: 80, defaultColor: 0, imageData: white(30, 60) },
        children: [
          { name: 'Blue', left: 150, top: 20, imageData: pixels(60, 60, [60, 90, 220, 255]) },
          { name: 'Turn', adjustment: { type: 'hue/saturation', master: { hue: 60, saturation: 10, lightness: 0 } } },
        ],
      },
      {
        name: 'Levels',
        opacity: 0.6,
        adjustment: { type: 'levels', channels: [{ shadowInput: 20, highlightInput: 220, shadowOutput: 0, highlightOutput: 255, midtoneInput: 1.3 }] },
      },
      { name: 'Balance', hidden: true, adjustment: { type: 'color balance', midtones: { cyanRed: 30, magentaGreen: -10, yellowBlue: 20 }, shadows: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 }, highlights: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 }, preserveLuminosity: true } },
    ],
  }),
)
type Row = { kind: string; name: string; hidden: boolean; clipping: boolean; mask: boolean; text?: string; children?: Row[] }
const rows = (layers: Layer[] = []): Row[] =>
  layers.map((l) => ({
    kind: l.children ? 'group ' + l.blendMode : l.adjustment ? l.adjustment.type : 'pixels',
    name: l.name!,
    hidden: !!l.hidden,
    clipping: !!l.clipping,
    mask: !!l.mask,
    ...(l.text ? { text: l.text.text } : {}),
    ...(l.children ? { children: rows(l.children) } : {}),
  }))
const kinds = (all: Row[]): string[] => all.map((r) => r.kind + (r.children ? '(' + kinds(r.children).join(', ') + ')' : ''))
try {
  await page.goto(url + '/?photo&new')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const results = await page.evaluate(async (encoded) => {
    const { Painter, item, blank, canvas, draw, Resources, Files, looks, writeLayers, readLayers, psdSummary, paperOf, setPaper } = (globalThis as any).forma
    const media = new Resources(new Files('test')),
      W = 300,
      H = 200
    const photo = canvas(W, H),
      x = draw(photo)
    for (let n = 0; n < 150; n++) {
      x.fillStyle = `hsl(${n * 47} ${20 + ((n * 13) % 80)}% ${15 + ((n * 29) % 75)}%)`
      x.fillRect((n % 15) * 20, Math.floor(n / 15) * 20, 20, 20)
    }
    const blob: Blob = await new Promise((ok) => photo.toBlob((b: any) => ok(b), 'image/png'))
    const source = await media.add(new File([blob], 'Photo.png', { type: 'image/png' }))
    const all = { x: W / 2, y: H / 2, w: W, h: H }
    const base = (o = {}) => item('image', 'Photo', { ...all, source: source.id, ...o })
    const box = (o = {}) => item('shape', 'Box', { x: 90, y: 70, w: 100, h: 80, shape: 'box', color: '#3c78c8', ...o })
    const adjust = (grade: any, o = {}) => item('adjust', 'Look', { ...all, grade, ...o })
    const hole = [{ id: 'm', color: '#000000', size: 90, softness: 0, opacity: 1, mode: 'hide', points: [{ x: 80, y: 80 }, { x: 160, y: 90 }] }]
    const title = item('text', 'Title', { x: 150, y: 150, w: 200, h: 40, size: 24, text: 'Hello', color: '#ffffff' })
    const docs: Record<string, any> = {}
    const scene = (name: string, items: any[], background = '#ffffff') =>
      (docs[name] = { ...blank('photo', W, H), name, background, sources: [source], items })
    for (const [name, grade] of Object.entries(looks)) if (Object.keys(grade as object).length) scene(name, [base(), adjust(grade), title])
    scene('curves', [base(), adjust({ contrast: 30, warmth: 20 }), box()])
    scene('invert', [base(), box(), adjust({ invert: 100 })])
    scene('gray', [base(), adjust({ mono: 100 })])
    scene('steps', [base(), adjust({ posterize: 4 })])
    scene('gray steps', [base(), adjust({ mono: 100, posterize: 3 }, { opacity: 0.5 })])
    scene('bright edges', [base({ grade: undefined }), adjust({ vignette: -40 })])
    scene('faint film', [base(), adjust({ vignette: 60, grain: 20, saturation: 30 }, { opacity: 0.5, strokes: hole })])
    scene('faint and masked', [base(), adjust({ saturation: 80 }, { opacity: 0.6, strokes: hole })])
    scene('soft mask', [base(), adjust({ invert: 100 }, { strokes: hole, maskFeather: 10 }), title])
    const corners = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }]
    const rim = corners.map((from, n) => ({ id: 'm' + n, color: '#000000', size: 120, softness: 0, opacity: 1, mode: 'hide', points: [from, corners[(n + 1) % 4]] }))
    scene('soft mask inside', [base(), adjust({ invert: 100 }, { strokes: rim, maskFeather: 10 })])
    scene('soft and fainter mask', [base(), adjust({ invert: 100 }, { strokes: hole, maskFeather: 10, maskDensity: 0.6 })])
    scene('soft photo', [base({ x: 100, y: 90, rotation: 20, w: 150, h: 100, strokes: hole.map((s) => ({ ...s, size: 30 })), maskFeather: 6 })])
    scene('blended', [base(), adjust({ contrast: 40 }, { blend: 'multiply', opacity: 0.7 })])
    scene('two', [base(), adjust({ contrast: 20 }), box(), adjust({ saturation: -60 }), title])
    scene('clipped', [base(), box(), adjust({ hue: 90, contrast: 10 }, { clipBelow: true }), title])
    scene('clipped to hidden', [base(), box({ hidden: true }), adjust({ hue: 90 }, { clipBelow: true }), title])
    scene('clipped to nothing', [base(), box({ opacity: 0 }), adjust({ grain: 30 }, { clipBelow: true }), title])
    const group = { id: 'g'.repeat(32), width: W, height: H, items: [box({ x: 110 }), box({ x: 150, y: 120, color: '#c83c28' })] }
    scene('clipped group', [base(), box({ x: 100, y: 80 }), item('smart', 'Group', { ...all, smart: group, photoshop: { group: true }, clipBelow: true, opacity: 0.5 })])
    scene('clipped to group', [base(), item('smart', 'Group', { ...all, smart: group, photoshop: { group: true } }), box({ clipBelow: true, color: '#ffcc00', w: 80 })])
    scene('see-through', [box({ opacity: 0.5 }), adjust({ saturation: 60, shadows: 20 })], 'transparent')
    scene('see-through film', [box(), adjust({ grain: 30 }), title], 'transparent')
    scene('hidden', [base(), adjust({ invert: 100 }, { hidden: true }), adjust({ blur: 5 }, { hidden: true, name: 'Haze' })])
    scene('own color', [base({ grade: { saturation: 50, contrast: 20 } }), box({ grade: { invert: 100 }, blend: 'multiply', opacity: 0.6, x: 200 }), title])
    scene('blur', [base(), box(), adjust({ contrast: 20 }), adjust({ blur: 4 }, { name: 'Haze' }), title])
    scene('grouped', [
      base(),
      { ...box(), group: 'g', groupName: 'Set' },
      { ...adjust({ contrast: 25 }), group: 'g', groupName: 'Set' },
      title,
    ])
    const inside = { id: 's'.repeat(32), width: W, height: H, items: [base(), adjust({ blur: 3 }, { name: 'Soft' }), adjust({ contrast: 30 })] }
    scene('smart', [item('smart', 'Object', { ...all, scale: 0.5, smart: inside }), title])
    scene('smart with color', [item('smart', 'Object', { ...all, scale: 0.5, grade: { contrast: 20 }, smart: { ...inside, items: [base(), box()] } })])
    scene('deep', [base(), adjust({ saturation: 30, grain: 10 }), title])
    docs.deep.depth = 16
    const pixels = (c: HTMLCanvasElement) => draw(c).getImageData(0, 0, c.width, c.height).data
    const off = (a: HTMLCanvasElement, b: HTMLCanvasElement) => {
      const p = pixels(a),
        q = pixels(b)
      let sum = 0
      for (let k = 0; k < p.length; k += 4) for (let n = 0; n < 4; n++) sum += Math.abs(p[k + n] * (n < 3 ? p[k + 3] / 255 : 1) - q[k + n] * (n < 3 ? q[k + 3] / 255 : 1))
      return sum / p.length
    }
    const text = async (b: Blob) => {
      const bytes = new Uint8Array(await b.arrayBuffer())
      let s = ''
      for (let k = 0; k < bytes.length; k += 30000) s += String.fromCharCode(...bytes.subarray(k, k + 30000))
      return btoa(s)
    }
    const out: any[] = []
    const check = async (name: string, d: any) => {
      await media.ready(d)
      setPaper(paperOf(d))
      const painter = new Painter(media)
      const notes: string[] = [],
        summary = await psdSummary(d, painter),
        want = painter.render(d)
      const file = new File([await writeLayers(d, painter, true, notes)], name + '.psd')
      const { doc } = await readLayers(file, media)
      await media.ready(doc)
      const again = new Painter(media).render(doc)
      setPaper()
      const picture: Blob = await new Promise((ok) => want.toBlob((b: any) => ok(b), 'image/png'))
      out.push({ name, notes, summary, psd: await text(file), png: await text(picture), off: off(want, again), types: doc.items.map((i: any) => i.type) })
    }
    for (const [name, d] of Object.entries(docs)) await check(name, d)
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
    const opened = await readLayers(new File([bytes], 'Opened.psd'), media)
    await check('opened', opened.doc)
    // An adjustment changed in Forma can't keep Photoshop's old settings.
    const changed = { ...opened.doc, items: opened.doc.items.map((i: any) => (i.name === 'Levels' ? { ...i, grade: { ...i.grade, saturation: 40 } } : i)) }
    await check('opened and changed', changed)
    // Too many pixels for separate layers.
    const large = { ...blank('photo', 6000, 5000), background: '#ffffff', sources: [source], items: [0, 1, 2, 3].map(() => base({ x: 3000, y: 2500, w: 6000, h: 5000 })) }
    large.items.splice(3, 0, item('adjust', 'Look', { x: 3000, y: 2500, w: 6000, h: 5000, grade: { contrast: 20 } }))
    const sheet = { x: 3000, y: 2000, w: 6000, h: 4000 },
      big = (items: any[]) => ({ ...blank('photo', 6000, 4000), background: '#ffffff', sources: [source], items: [base(sheet), ...items] }),
      noir = (o = {}) => item('adjust', 'Noir', { ...sheet, grade: looks.Noir, strokes: hole, ...o })
    const inGroup = { id: 'l'.repeat(32), width: 6000, height: 4000, items: [0, 1, 2].map(() => base(sheet)) }
    const sizes: Record<string, any> = {}
    const size = async (name: string, d: any, editable = true) => {
      const painter = new Painter(media),
        notes: string[] = []
      await media.ready(d)
      const summary = await psdSummary(d, painter)
      const { doc } = await readLayers(new File([await writeLayers(d, painter, editable, notes)], name + '.psd'), media)
      sizes[name] = { notes, summary, types: doc.items.map((i: any) => i.type) }
    }
    await size('visible', large)
    await size('hidden', big([noir({ hidden: true })]))
    await size('hidden, pixels only', big([noir({ hidden: true })]), false)
    await size('film', big([noir()]))
    await size('group', big([item('smart', 'Three', { ...sheet, smart: inGroup, photoshop: { group: true }, opacity: 0.5 })]))
    return { out, sizes }
  }, original.toString('base64'))
  if (keep) await mkdir(keep, { recursive: true })
  const found: Record<string, { rows: Row[]; kinds: string[]; psd: ReturnType<typeof readPsd>; summary: any; notes: string[]; types: string[] }> = {}
  for (const r of results.out) {
    const bytes = Buffer.from(r.psd, 'base64')
    if (keep) {
      await writeFile(`${keep}/${r.name}.psd`, bytes)
      await writeFile(`${keep}/${r.name}.png`, Buffer.from(r.png, 'base64'))
    }
    const psd = readPsd(bytes, { useImageData: true, skipThumbnail: true })
    const all = rows(psd.children)
    found[r.name] = { psd, rows: all, kinds: kinds(all), summary: r.summary, notes: r.notes, types: r.types }
    console.log(r.name.padEnd(20), r.off.toFixed(2).padStart(6), ' ', kinds(all).join(' · '))
  }
  // Only the strength of a see-through group made of several adjustments is approximate when Forma opens it.
  for (const r of results.out) if (r.name !== 'gray steps') assert.ok(r.off < 1.2, r.name + ' looks different: ' + r.off)
  const is = (name: string, ...want: string[]) => assert.deepEqual(found[name].kinds, want, name)
  is('two', 'pixels', 'pixels', 'curves', 'pixels', 'channel mixer', 'pixels')
  assert.equal(found.two.rows[5].text, 'Hello')
  assert.equal(found.two.summary.adjusts, 2)
  assert.deepEqual(found.two.types, ['image', 'image', 'adjust', 'image', 'adjust', 'text'])
  is('curves', 'pixels', 'pixels', 'curves', 'pixels')
  is('gray', 'pixels', 'pixels', 'channel mixer')
  is('invert', 'pixels', 'pixels', 'pixels', 'invert')
  is('Cobalt', 'pixels', 'pixels', 'color lookup', 'pixels')
  is('Noir', 'pixels', 'pixels', 'group pass through(channel mixer, pixels, pixels)', 'pixels')
  is('deep', 'pixels', 'pixels', 'group pass through(color lookup, pixels)', 'pixels')
  const lookup = found.Cobalt.psd.children![2].adjustment as Extract<Layer['adjustment'], { type: 'color lookup' }>
  assert.ok(lookup.profile?.length && lookup.lut3DFileData?.length, 'Photoshop draws from the profile and shows the file')
  assert.equal(found['faint and masked'].rows[2].mask, true)
  assert.ok(Math.abs(found['faint and masked'].psd.children![2].opacity! - 0.6) < 0.01)
  assert.equal(found.blended.psd.children![2].blendMode, 'multiply')
  assert.equal(found.clipped.rows[3].clipping, true)
  is('grouped', 'pixels', 'pixels', 'group pass through(pixels, curves)', 'pixels')
  // Hidden adjustments stay, except for those that Photoshop doesn't have.
  assert.equal(found.hidden.rows[2].hidden, true)
  assert.deepEqual(found.hidden.summary.omitted, ['Haze'])
  assert.deepEqual(found.hidden.summary.merged, [])
  // A layer's own color is a layer clipped to it, and goes back to it in Forma.
  is('own color', 'pixels', 'pixels', 'channel mixer', 'pixels', 'invert', 'pixels')
  assert.deepEqual(found['own color'].types, ['image', 'image', 'image', 'text'])
  assert.ok(found['smart with color'].psd.children![1].placedLayer)
  // Nothing is lost when an adjustment has to be merged.
  is('blur', 'group pass through(pixels, pixels, pixels, curves)', 'pixels', 'pixels')
  assert.equal(found.blur.rows[0].hidden, true)
  assert.deepEqual(found.blur.rows[0].children!.map((r) => r.name), ['Background', 'Photo', 'Box', 'Look'])
  assert.deepEqual(found.blur.summary.merged, ['“Haze” (blur)'])
  assert.deepEqual(found.smart.summary.merged, ['“Soft” (blur)'])
  assert.deepEqual(found['see-through film'].summary.merged, ['“Look” (grain over empty areas)'])
  is('opened', 'pixels', 'group normal(pixels, pixels)', 'group multiply(pixels, hue/saturation)', 'levels', 'color balance')
  assert.ok(Math.abs(found.opened.psd.children![1].opacity! - 0.5) < 0.01)
  assert.ok(found.opened.rows[2].mask)
  const levels = found.opened.psd.children![3].adjustment as Extract<Layer['adjustment'], { type: 'levels' }>
  assert.equal(levels.channels![0].highlightInput, 220)
  assert.equal(found['opened and changed'].rows[3].kind, 'color lookup')
  // Clipped to a layer that doesn't show, an adjustment changes nothing and stays.
  is('clipped to hidden', 'pixels', 'pixels', 'pixels', 'channel mixer', 'pixels')
  assert.equal(found['clipped to hidden'].rows[3].clipping, true)
  assert.deepEqual(found['clipped to nothing'].summary.merged, [])
  // Photoshop can't clip a group, but it can clip to one.
  assert.ok(found['clipped group'].psd.children![3].placedLayer)
  is('clipped to group', 'pixels', 'pixels', 'group normal(pixels, pixels)', 'pixels')
  // A soft mask that reaches the edge of the page fades there in Forma, and only its pixels can say so.
  const soft = (name: string) => found[name].psd.children![2].mask!.userMaskFeather || 0
  assert.equal(soft('soft mask'), 0)
  assert.equal(soft('soft mask inside'), 10)
  // A file that is too large gives up as little as it can, and says so before it is saved.
  const { sizes } = results
  for (const s of Object.values(sizes)) if (s !== sizes['hidden, pixels only']) assert.deepEqual(s.notes, s.summary.notes)
  assert.match(sizes.visible.notes.join(), /adjustments are merged/)
  assert.match(sizes.hidden.notes.join(), /left out \(Noir\)/)
  assert.deepEqual(sizes.hidden.types, ['image', 'image'])
  assert.equal(sizes.hidden.summary.adjusts, 0)
  assert.deepEqual(sizes['hidden, pixels only'].types, ['image', 'image'])
  assert.match(sizes.film.notes.join(), /adjustments are merged/)
  assert.equal(sizes.film.summary.adjusts, 0)
  assert.match(sizes.group.notes.join(), /groups become smart objects/)
  assert.deepEqual(sizes.group.types, ['image', 'image', 'smart'])

  // The export window says what has to be merged before anything is saved.
  const blurred = Buffer.from(results.out.find((r) => r.name === 'two').psd, 'base64')
  await page.getByLabel('Project name', { exact: true }).fill('Save')
  await click('Create project')
  await page.locator('.s-stage').waitFor()
  await page.locator('.suite>input[type=file]').setInputFiles({ name: 'Two.psd', mimeType: 'image/vnd.adobe.photoshop', buffer: blurred })
  await page.locator('.s-layer').nth(3).waitFor()
  await click('Save or share')
  await click('PSD')
  await page.locator('.s-meta').filter({ hasText: '2 adjustments' }).waitFor()
  assert.equal(await page.getByText('Photoshop has no match').count(), 0)
  await page.keyboard.press('Escape')
  await page.locator('.s-layer-name').filter({ hasText: 'Look' }).first().click()
  await click('Super 8')
  await click('Save or share')
  await click('PSD')
  await page.getByText('Photoshop has no match for “Look” (sharpen)').waitFor()
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/psd-save.png' })
  const [saved] = await Promise.all([page.waitForEvent('download'), click('Export PSD')])
  await page.getByText('Merged for Photoshop: “Look” (sharpen)').first().waitFor()
  const file = rows(readPsd(await readFile(await saved.path()), { useImageData: true, skipThumbnail: true }).children)
  assert.equal(file[0].name, 'Layers before merging')
  assert.deepEqual(errors, [])
  console.log('PASS · Photoshop files keep adjustments, groups and clipped layers, and say what was merged.')
} catch (e) {
  await page.screenshot({ path: '/tmp/psd-save-fail.png' })
  throw e
} finally {
  await browser.close()
}
