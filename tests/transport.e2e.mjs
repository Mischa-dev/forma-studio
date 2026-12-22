import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runHosted } from './hostedHarness.mjs'

await runHosted(
  36857,
  async ({ client, click, home, text, label, saved, url, disconnect, library }) => {
    const a = await client('iris'),
      b = await client('luna')
    assert.equal(new URL(url).protocol, 'https:')
    const reopened = async (path) => {
      const ready = [a, b].map((p) =>
        p.waitForEvent('websocket', {
          predicate: (ws) => ws.url() === url.replace('https:', 'wss:') + path,
          timeout: 16000,
        }),
      )
      disconnect()
      await Promise.all(ready)
      await text(a, '2 live').waitFor()
    }
    await click(a, 'Try Neon Drift')
    await click(a, 'Open demo')
    await text(a, '1 live').waitFor()
    assert.equal((await library(b)).songs.length, 0)
    await click(a, 'Share')
    await click(a, 'Share with luna')
    await text(a, 'Shared with luna').waitFor()
    await click(a, 'Close dialog')
    await home(b)
    await b.locator('.lib-song').waitFor()
    await click(b, 'Resume project')
    await text(a, '2 live').waitFor()
    await reopened('/api/session')
    await click(b, 'Mute Glass Lead')
    await a.locator('[aria-label="Mute Glass Lead"][aria-pressed=true]').waitFor()
    await click(a, 'Share')
    await click(a, 'Stop sharing')
    await b.getByText('This project is no longer available to your account.').waitFor()
    await click(a, 'Close dialog')
    assert.equal((await library(b)).songs.length, 0)
    console.log(
      'PASS HTTPS/WSS loopback: private Music, both reconnected, peer mute visible, revocation removed guest access',
    )
    await click(a, 'Assistant')
    await click(a, 'Connect an agent')
    const pairing = a.locator('.agent-pair')
    try {
      const waiting = a.waitForEvent('websocket', {
        predicate: (ws) => ws.url() === url.replace('https:', 'wss:') + '/api/agent',
        timeout: 16000,
      })
      await click(a, 'Create pairing code')
      await waiting
      // Establish the editor half of the bridge only. No client reads the code.
      await label(a, 'Private pairing code').waitFor()
    } finally {
      await pairing.getByRole('button', { name: 'Disconnect' }).click()
    }
    await pairing.getByRole('button', { name: 'Connect an agent' }).waitFor()
    console.log(
      'PASS HTTPS/WSS loopback: opt-in editor bridge opened and disconnected without attaching a client',
    )
    await home(a)
    await click(a, 'Open Boards')
    await click(a, 'Explore an example')
    await click(a, 'Board actions')
    await click(a, 'Song & project map')
    const button = (p, name) => p.locator('.bm-modal').getByRole('button', { name, exact: true }).click()
    await button(a, 'New song map')
    await saved(a)
    await a.keyboard.press('Escape')
    await a.locator('.bm-modal').waitFor({ state: 'hidden' })
    await click(a, 'Share project')
    await click(a, 'Share with luna')
    await text(a, 'Shared with luna').waitFor()
    await click(a, 'Close')
    await b.goto(a.url())
    await text(a, '2 live').waitFor()
    await reopened('/api/updates')
    await click(b, 'Board actions')
    await click(b, 'Song & project map')
    await button(b, 'Edit section 1')
    await label(b, 'Section name').fill('Bridge after reconnect')
    await button(b, 'Save section')
    await saved(b)
    await click(a, 'Board actions')
    await click(a, 'Song & project map')
    await a.locator('.bm-modal').getByText('Bridge after reconnect', { exact: true }).waitFor()
    const [dl] = await Promise.all([a.waitForEvent('download'), button(a, 'Export timeline CSV')])
    assert.ok((await readFile(await dl.path(), 'utf8')).includes('Bridge after reconnect'))
    console.log(
      'PASS HTTPS/WSS loopback: both Boards editors reconnected; guest edit arrived in owner timeline export',
    )
  },
  { tls: true },
)
