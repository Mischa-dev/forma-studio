import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { blank } from '../src/music'
import type { Project } from '../src/model'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(10000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const click = (name: string | RegExp) => page.getByRole('button', { name, exact: true }).first().click()
async function saved(): Promise<Project> {
  await click('Save or share')
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Forma project/ }).click(),
  ])
  await page.keyboard.press('Escape')
  return JSON.parse(readFileSync(await file.path(), 'utf8'))
}
try {
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Band.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...blank(), name: 'Band' })),
  })
  await page.locator('.project-name').filter({ hasText: 'Band' }).waitFor()

  // Lay out a whole song from nothing.
  await click('Session players')
  await page.getByRole('button', { name: /^Rock/ }).click()
  await click('Full song')
  await click('Add the band')
  await page.locator('.players').waitFor()
  assert.equal(await page.locator('.track').count(), 4)
  let p = await saved()
  assert.equal(p.bpm, 128)
  assert.equal(p.markers?.length, 8)
  assert.equal(p.tracks[0].clips[0].player?.style, 'rock')

  // Change how the drummer plays one chorus.
  const chorus = page.locator('.region').filter({ hasText: 'Rock · Chorus' }).first()
  await chorus.dblclick()
  await page.getByRole('option', { name: /^Funk/ }).click()
  await click('Linear')
  await page.getByRole('slider', { name: 'Loudness and complexity' }).press('ArrowUp')
  p = await saved()
  const played = p.tracks[0].clips.find((c) => c.name === 'Funk · Chorus')!
  assert.equal(played.player?.groove, 2)
  assert.ok(played.notes.length > 40)

  // Redo one bar, then lift a note out of another by hand.
  await click(/^Bar 14/)
  await click('Redo bar 14')
  await click(/^Bar 14/)
  await click('Edit notes')
  await page.locator('.dock .tabs').getByRole('button', { name: 'Player', exact: true }).click()
  p = await saved()
  assert.equal(p.tracks[0].clips.find((c) => c.id === played.id)!.player?.edits?.length, 1)
  await click(/^Bar 15/)
  await click('Keep as is')
  await page.getByRole('button', { name: 'Bar 15, your notes' }).waitFor()
  await click('Give back to player')
  await page.getByRole('button', { name: 'Bar 15', exact: true }).waitFor()
  await click(/^Bar 15/)

  // It becomes an ordinary region, and undo brings the player back.
  await click('Turn into notes')
  assert.equal(
    await page.locator('.dock .tabs').getByRole('button', { name: 'Player', exact: true }).count(),
    0,
  )
  await click(/^Undo/)
  await page.locator('.dock .tabs').getByRole('button', { name: 'Player', exact: true }).click()
  await page.locator('.players').waitFor()

  // A new region on the track is played by the same person, and the whole band makes sound.
  await click('Play (Space)')
  await page.waitForTimeout(1500)
  assert.ok(
    await page
      .locator('.track .meter > div')
      .evaluateAll((all) => all.some((el) => !/scaleY\(0\)/.test((el as HTMLElement).style.transform))),
  )
  assert.deepEqual(errors, [])
  console.log('Session players passed')
} finally {
  await browser.close()
}
