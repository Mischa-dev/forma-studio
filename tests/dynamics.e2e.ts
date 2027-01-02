import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { makeFx } from '../src/fx'

// A song saved before the compressor was corrected says so, keeps its sound
// until someone switches it, and can be switched back with Undo.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(15000)
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await button('Save or share').waitFor()
  const song = JSON.parse(readFileSync('Candy-Circuit.forma', 'utf8'))
  const { exact: _, ...older } = makeFx('compressor', { ratio: 6 })
  song.tracks = song.tracks.filter((t: { name: string }) => t.name === 'Chords')
  song.tracks[0].fx = [older]
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Older.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await button('Mute Chords').waitFor()

  if (!(await page.locator('.fx-rack').count())) await page.getByRole('button', { name: /^(Effects|Inserts|FX)/ }).first().click()
  const change = button('Use the corrected version')
  await change.waitFor()
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-old.png' })
  await button('Reset effect').click()
  await change.waitFor()
  await change.click()
  await change.waitFor({ state: 'detached' })
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-new.png' })
  await page.getByRole('button', { name: /^Undo/ }).first().click()
  await change.waitFor()
  await change.click()
  await change.waitFor({ state: 'detached' })
  await button('Duplicate effect').click()
  assert.equal(await page.locator('.fx-row').count(), 2)
  assert.equal(await change.count(), 0)
  await button('Add effect').click()
  await page.getByRole('searchbox', { name: 'Search effects' }).fill('limiter')
  await page.keyboard.press('Enter')
  await page.locator('.fx-row.selected', { hasText: 'Limiter' }).waitFor()
  assert.equal(await change.count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS older dynamics keep their sound until switched')
} finally {
  await browser.close()
}
