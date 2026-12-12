import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import type { Doc } from '../src/suite/model'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1330, height: 828 } })
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.setDefaultTimeout(12000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const saved = async () => {
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
}

async function fill(name: string, value: string) {
  const field = label(name)
  await field.fill(value)
  await field.press('Enter')
}
async function archive() {
  await click('File menu')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const buffer = await readFile(await dl.path())
  return JSON.parse(strFromU8(unzipSync(buffer)['project.json'])) as Doc
}
import { writeFile } from 'node:fs/promises'
import { story } from '../src/suite/shotPlan'
async function download(name: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(name)])
  return readFile(await file.path())
}
async function noOverflow(cls: string) {
  const q = await page.locator(cls).evaluate((el) => [el.scrollWidth, el.clientWidth])
  assert.ok(q[0] <= q[1] + 1, cls + ' overflows ' + q)
}

import { localDay, plus } from '../src/board/planner/calendar'
import { work } from '../src/board/planner/work'
const planner = page.locator('.p-planner')
const press = (name: string) => planner.getByRole('button', { name, exact: true }).click()
const edit = page.locator('.p-edit')
const field = (name: string) => edit.getByLabel(name, { exact: true })
const day = localDay(),
  tomorrow = plus(day, 1)
const size = (width = 1330, height = 828) => page.setViewportSize({ width, height })
try {
  await page.goto(url + '/?board')
  await click('Storyboard templates')
  await page.getByRole('button', { name: /Song teaser/ }).click()
  await saved()
  await click('Production planner')
  await press('Edit First light')
  await field('Assigned to').fill('Jade')
  await field('Due date').fill(day)
  await field('Shot status').selectOption('Filmed')
  await field('Location').fill('Quarry')
  await press('Save changes')
  await planner.locator('.p-state-2').getByText('First light').waitFor()
  await press('Edit Cut a 15-second teaser')
  await field('Assigned to').fill('Marco')
  await field('Due date').fill(day)
  await field('Stage').selectOption('In progress')
  await field('Priority').selectOption('High')
  await field('Notes').fill('Use take 4, edit B. 🎶')
  await shot('p-edit')
  await press('Save changes')
  await press('New task')
  await field('Task name').fill('Add a thumbnail')
  await field('Checklist').selectOption('')
  await field('New checklist name').fill('Launch')
  await field('Assigned to').fill('Jade')
  await field('Due date').fill(tomorrow)
  await field('Stage').selectOption('Review')
  await edit.getByRole('button', { name: 'Add task', exact: true }).click()
  await edit.waitFor({ state: 'detached' })
  await planner.locator('.p-state-2').getByText('Add a thumbnail').waitFor()
  await shot('p-stages')
  await btn('Edit Add a thumbnail').dragTo(planner.locator('section[aria-label="Done"]'))
  await planner.locator('.p-state-3').getByText('Add a thumbnail').waitFor()
  await press('Undo · Update task')
  await planner.locator('.p-state-2').getByText('Add a thumbnail').waitFor()
  await press('Redo · Update task')
  await press('Reopen Add a thumbnail')
  await press('Templates')
  await field('Checklist template').selectOption('Shoot a video')
  await field('Start date').fill(day)
  await field('Assigned to').fill('Jade')
  await press('Add 8 tasks')
  await planner.getByText('Make a rough cut', { exact: true }).waitFor()
  await press('Calendar')
  await noOverflow('.p-month')
  await shot('p-month')
  const tomorrowBtn = planner.getByRole('button', { name: 'Add task on ' + tomorrow, exact: true })
  await planner
    .locator('.p-month')
    .getByRole('button', { name: 'Edit First light', exact: true })
    .dragTo(tomorrowBtn)
  await tomorrowBtn.locator('..').getByText('First light', { exact: true }).waitFor()
  await press('List')
  await planner.getByLabel('Filter by person').selectOption('@Jade')
  assert.equal(await planner.locator('.p-list article').count(), 10)
  await shot('p-list')
  const ics = (await download('Export open dates to calendar')).toString()
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, 10)
  assert.ok(!ics.includes('Marco'))
  const csv = (await download('Export shown items to CSV')).toString()
  assert.ok(csv.includes('Quarry'))
  await size(320, 620)
  await noOverflow('.p-planner>.s-modal-body')
  await noOverflow('.p-work')
  await shot('p-list-mobile')
  await press('Clear filters')
  await press('Calendar')
  await noOverflow('.p-planner>.s-modal-body')
  await noOverflow('.p-work')
  await shot('p-month-mobile')
  await press('Add task for ' + day)
  await noOverflow('.p-edit>.s-modal-body')
  await shot('p-new-mobile')
  await field('Task name').fill('Print the call sheet')
  await edit.getByRole('button', { name: 'Add task', exact: true }).click()
  await planner.locator('.p-handheld').getByText('Print the call sheet').waitFor()
  await press('Board')
  await noOverflow('.p-work')
  await size()
  await press('Close')
  await saved()
  const d = await archive()
  assert.equal(story(d)[0].shot?.due, tomorrow)
  assert.equal(story(d)[0].shot?.status, 'Filmed')
  assert.equal(work(d).find((q) => q.name === 'Print the call sheet')?.due, day)
  assert.equal(work(d).find((q) => q.owner === 'Marco')?.notes, 'Use take 4, edit B. 🎶')
  await page.goto(url + '/')
  await click('Schedule')
  await page.locator('.p-go').filter({ hasText: 'First light' }).waitFor()
  await shot('p-today')
  await size(360, 710)
  await noOverflow('.p-agenda .s-modal-body')
  await shot('p-today-phone')
  await page.locator('.p-go').filter({ hasText: 'First light' }).click()
  await edit.waitFor()
  assert.equal(await field('Assigned to').inputValue(), 'Jade')
  assert.equal(await field('Shot status').inputValue(), 'Filmed')
  await press('Find on board')
  await planner.waitFor({ state: 'detached' })
  assert.ok(!page.url().includes('plan='))
  await page.keyboard.press('Shift+p')
  await planner.waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS · planner linked to shots, dragged stages and dates, CSV + ICS, mobile task, home schedule and shot deep link.',
  )
} catch (e) {
  await shot('planner-fail')
  console.log((await page.locator('body').innerText()).slice(0, 850))
  throw e
} finally {
  await browser.close()
}
