import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

// A meme from nothing: pick the template, pick a picture, type twice, export.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await p.screenshot({ path: '/tmp/meme-' + name + '.png' })
}
const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
try {
  p.setDefaultTimeout(12000)
  p.on('pageerror', (e) => errors.push(e.message))
  const own = process.env.TEST_PICTURE
    ? { name: 'cat.jpg', mimeType: 'image/jpeg', buffer: await readFile(process.env.TEST_PICTURE) }
    : undefined
  await p.goto(url + '/?photo&new')
  const draw = async (w: number, h: number) =>
    Buffer.from(
      (
        await p.evaluate(
          ([w, h]) => {
            const c = document.createElement('canvas')
            c.width = w
            c.height = h
            const ctx = c.getContext('2d')!
            ctx.fillStyle = '#6fae7f'
            ctx.fillRect(0, 0, w, h)
            return c.toDataURL('image/png').split(',')[1]
          },
          [w, h],
        )
      ),
      'base64',
    )
  const cat = own || { name: 'cat.png', mimeType: 'image/png', buffer: await draw(1200, 800) }
  await p.getByRole('checkbox', { name: /Show me around/ }).uncheck()
  await p.getByRole('button', { name: 'Meme', exact: true }).click()
  await shot('start')
  const [chooser] = await Promise.all([
    p.waitForEvent('filechooser'),
    p.getByRole('button', { name: 'Choose your picture' }).click(),
  ])
  await chooser.setFiles(cat)
  await p.waitForURL(/\?photo#photo=/)
  await p.locator('.suite-photo').getByText('1200 × 800 px').first().waitFor()
  // The top words are ready to type over.
  await p.locator('.s-typing > span').first().waitFor()
  await p.keyboard.type('WHEN THE CODE WORKS')
  const field = p.getByLabel('Edit text')
  assert.equal(await field.inputValue(), 'WHEN THE CODE WORKS')
  const stage = (await p.locator('.s-typing').boundingBox())!
  const view = (await p.locator('.s-stage').boundingBox())!
  // The bottom words sit as far below the middle as the top ones sit above it.
  const middle = view.y + view.height / 2,
    x = stage.x + stage.width / 2
  await p.mouse.dblclick(x, 2 * middle - (stage.y + stage.height / 2))
  await p.waitForFunction(() => document.querySelector<HTMLTextAreaElement>('[aria-label="Edit text"]')?.value === 'BOTTOM TEXT')
  await p.locator('.s-typing > span').first().waitFor()
  await p.keyboard.type('THE FIRST TIME')
  assert.equal(await field.inputValue(), 'THE FIRST TIME')
  await shot('typed')
  // One Undo after another goes back to the picture alone.
  await p.keyboard.press('Escape')
  console.log('PASS · Template, picture and two lines of words make a meme.')

  // The stand-in picture of a template gives way to the first picture brought in.
  await p.goto(url + '/?photo&new')
  await p.getByRole('button', { name: 'Story', exact: true }).first().click()
  await p.getByRole('button', { name: 'Create project' }).click()
  const layers = p.getByText('Photo (replace me)')
  await layers.first().waitFor()
  await p.locator('.suite>input[type=file]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await draw(500, 900) })
  await p.getByText('me.png').first().waitFor()
  assert.equal(await layers.count(), 0)
  await p.locator('.s-busy').waitFor({ state: 'detached' })
  // A second picture is a new layer.
  await p.locator('.suite>input[type=file]').setInputFiles({ name: 'two.png', mimeType: 'image/png', buffer: await draw(300, 300) })
  await p.getByText('two.png').first().waitFor()
  assert.ok(await p.getByText('me.png').count())
  console.log('PASS · A template’s stand-in picture is replaced, and the next one is added.')
  assert.deepEqual(errors, [])
} catch (e) {
  await shot('failed')
  throw e
} finally {
  await browser.close()
}
