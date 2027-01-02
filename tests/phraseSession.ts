import { readFile } from 'node:fs/promises'
import type { Browser, Page } from 'playwright-core'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'

export const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
export const region = (p: Page, name: string) => p.locator('.region', { hasText: name }).first()
export async function save(p: Page) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await file.path(), 'utf8'))
}

export async function openPhrase(browser: Browser, hits: number[] = []) {
  const errors: string[] = []
  const song = blank()
  const lead = makeTrack('piano'),
    drums = makeTrack('drums', 1)
  lead.name = 'Keys'
  drums.name = 'Kit'
  lead.clips = [
    {
      name: 'Loose phrase',
      id: 'melody',
      start: 0,
      duration: 4,
      notes: [
        { id: 'one', start: 0.3, duration: 0.75, pitch: 60, velocity: 0.8 },
        { id: 'two', start: 1.41, duration: 0.25, pitch: 63, velocity: 0.7 },
        { id: 'other', start: 2.31, duration: 0.33, pitch: 67, velocity: 0.4 },
        { id: 'trimmed', start: 4.2, duration: 0.25, pitch: 65, velocity: 0.7 },
      ],
    },
  ]
  drums.clips = [
    {
      name: 'Backbeat',
      id: 'rhythm',
      start: 0,
      duration: 4,
      notes: hits.map((start, index) => ({
        id: 'beat' + index,
        start,
        duration: 0.12,
        pitch: 42,
        velocity: 0.8,
      })),
    },
  ]
  song.tracks = [lead, drums]

  const one = await browser.newPage({ hasTouch: true }),
    two = await browser.newPage()
  for (const p of [one, two]) {
    p.setDefaultTimeout(12000)
    p.on('pageerror', (e) => errors.push(e.message))
  }
  await one.goto(url + '/?studio')
  await button(one, 'Save or share').waitFor()
  await one.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Duet.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await region(one, 'Loose phrase').waitFor()
  await button(one, 'Save or share').click()
  await button(one, 'Share with people').click()
  await button(one, 'Start session').click()
  await one.getByText('Live', { exact: true }).waitFor()
  await two.goto(one.url())
  await one.getByText('2 connected').waitFor()
  await button(one, 'Close dialog').click()
  await region(one, 'Loose phrase').dblclick()
  const note = one.locator('.pr-note').first()
  await note.click()
  await one
    .locator('.pr-note')
    .nth(1)
    .click({ modifiers: ['Shift'] })
  const original = lead.clips[0].notes

  return { one, two, errors, lead, drums, original }
}
