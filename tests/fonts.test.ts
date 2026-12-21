import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { blank, docSchema, filesOf, item, nano, type Doc, type Face } from '../src/suite/model'
import { mergeDoc } from '../src/suite/merge'
import { archive, unarchive } from '../src/suite/storage'
import {
  cleanFamily,
  isCollection,
  pickFace,
  readFont,
  separate,
  splitCollection,
  withoutCovered,
} from '../src/suite/fontFiles'
import { planChanges } from '../src/suite/assist/actions'

const read = async (path: string) => new Uint8Array(await readFile(path))
const block = (style: string) => read('tests/fixtures/fonts/Forma' + style + '.ttf')
const face = (family: string, id = nano()): Face => ({
  id,
  family,
  name: family + '.ttf',
  mime: 'font/ttf',
  bytes: 4,
  from: 400,
  to: 400,
  italic: false,
})
const titled = (font: string, fonts?: Face[]): Doc => ({
  ...blank('photo', 200, 200),
  items: [item('text', 'Title', { text: 'Title', font })],
  fonts,
})

/** Pack fonts the way computers ship them, with table offsets from the file's start. */
function collect(fonts: Uint8Array[]) {
  const header = 12 + fonts.length * 4
  const out = new Uint8Array(fonts.reduce((n, f) => n + f.length, header))
  const view = new DataView(out.buffer)
  out.set(new TextEncoder().encode('ttcf'))
  view.setUint32(4, 0x10000)
  view.setUint32(8, fonts.length)
  let at = header
  fonts.forEach((f, n) => {
    out.set(f, at)
    view.setUint32(12 + n * 4, at)
    for (let t = 0; t < view.getUint16(at + 4); t++) {
      const row = at + 12 + t * 16 + 8
      view.setUint32(row, view.getUint32(row) + at)
    }
    at += f.length
  })
  return out
}

test('Font files describe their own family, weight and license', async () => {
  const regular = await readFont(await block('Blocks-Regular'), 'a.ttf')
  assert.equal(regular.family, 'Forma Blocks')
  assert.deepEqual([regular.from, regular.to, regular.italic, regular.restricted], [400, 400, false, false])
  assert.equal(regular.postscript, 'FormaBlocks-Regular')
  assert.equal((await readFont(await block('Private-Regular'), 'c.ttf')).restricted, true)
  const variable = await readFont(
    await read('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'),
    'inter.woff2',
  )
  assert.deepEqual([variable.from, variable.to, variable.mime], [100, 900, 'font/woff2'])
  // Forma's interface uses Inter, so a different copy never replaces it.
  assert.equal(variable.family, 'Inter (added)')
  await assert.rejects(readFont(new Uint8Array([1, 2, 3, 4]), 'x.ttf'))
})

test('Families in one collection file become separate fonts', async () => {
  const fonts = [await block('Blocks-Regular'), await block('Blocks-Bold')]
  const all = collect(fonts)
  assert.ok(isCollection(all))
  const parts = splitCollection(all)
  assert.deepEqual(
    (await Promise.all(parts.map((p) => readFont(p, 'all.ttc')))).map((f) => f.from),
    [400, 700],
  )
})

test('Styles of one family stay apart and variable fonts replace static copies', async () => {
  const a = await readFont(await block('Blocks-Regular'), 'a.ttf')
  const variable = { ...a, from: 100, to: 900 }
  assert.deepEqual(withoutCovered([variable, a]), [variable])
  const [, other] = separate(
    [a, { ...a, postscript: 'FormaBlocks-Display', style: 'Display' }],
    () => undefined,
  )
  assert.equal(other.family, 'Forma Blocks Display')
  const bold = { ...a, from: 700, to: 700 },
    italic = { ...a, italic: true }
  assert.equal(pickFace([a, bold, italic], a.family, 650), bold)
  assert.equal(pickFace([a, bold, italic], a.family, 400, true), italic)
  assert.equal(pickFace([a], 'Other'), undefined)
})

test('Family names stay safe inside canvas and CSS font strings', () => {
  assert.equal(cleanFamily('Bad"; url(x)\\'), 'Bad url(x)')
  assert.equal(cleanFamily('"'), 'My font')
  assert.equal(cleanFamily('Noto Sans 日本語'), 'Noto Sans 日本語')
  assert.ok(docSchema.safeParse(titled('Forma Blocks')).success)
  assert.ok(!docSchema.safeParse(titled('Bad", serif')).success)
  assert.ok(!docSchema.safeParse(titled('Anton', [face('Anton')])).success)
})

test('Portable projects carry their fonts and open without a damaged one', async () => {
  const font = face('Forma Blocks')
  const data = new Map([[font.id, new Blob(['font'], { type: font.mime })]])
  const file = await archive(titled('Forma Blocks', [font]), { blob: async (s) => data.get(s.id)! })
  const opened = new Map<string, Blob>()
  const doc = await unarchive(new File([file], 'a.zip'), { add: (s, blob) => void opened.set(s.id, blob) })
  assert.equal(doc.fonts!.length, 1)
  assert.notEqual(doc.fonts![0].id, font.id)
  assert.equal(await opened.get(filesOf(doc)[0].id)!.text(), 'font')
  const wrong = await archive(titled('Forma Blocks', [{ ...font, bytes: 99 }]), {
    blob: async (s) => data.get(s.id)!,
  })
  const plain = await unarchive(new File([wrong], 'b.zip'), { add: () => {} })
  assert.deepEqual(plain.fonts, [])
  assert.equal(plain.items[0].font, 'Forma Blocks')
})

test('A font someone just picked survives another person dropping it', () => {
  const font = face('Forma Blocks')
  const base = titled('Forma Blocks', [font])
  const second = item('text', 'Second', { text: 'Two', font: 'Forma Blocks' })
  const mine = { ...base, items: [...base.items, second] }
  const theirs = { ...base, items: [{ ...base.items[0], font: 'Anton' }], fonts: undefined }
  const merged = mergeDoc(base, mine, theirs)
  assert.deepEqual(merged.fonts, [font])
  assert.deepEqual(
    merged.items.map((i) => i.font),
    ['Anton', 'Forma Blocks'],
  )
})

test('Forma’s assistant reuses added fonts but never invents one', () => {
  const doc = titled('Forma Blocks')
  const use = (font: string) =>
    planChanges(doc, [], 0, {
      answer: '',
      actions: [{ op: 'add', type: 'text', props: { text: 'Hi', font } }],
    })
  assert.equal(use('Forma Blocks').doc.items[1].font, 'Forma Blocks')
  assert.equal(use('Anton').doc.items[1].font, 'Anton')
  assert.throws(() => use('Imaginary Sans'), /isn’t in this project/)
})
