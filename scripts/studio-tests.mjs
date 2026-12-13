import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const port = process.env.TEST_PORT || '34678'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:' + port
const local = !process.env.STUDIO_URL
const bundle = process.env.STUDIO_BUNDLE && resolve(process.env.STUDIO_BUNDLE)
const env = {
  ...process.env,
  FORMA_DATA: '',
  FORMA_INVITE_CODE: '',
  FORMA_HOME_CONFIG: '',
  PUBLIC_ORIGIN: '',
}
delete env.FORMA_INVITE_CODE
if (bundle) env.STUDIO_BUNDLE = bundle
const choose = process.argv.slice(2)
const files = readdirSync('tests')
  .filter((file) => file.endsWith('.e2e.ts') || file.endsWith('.e2e.mjs'))
  .filter((file) => !choose.length || choose.includes(file) || choose.includes(file.split('.')[0]))
  .filter(
    (file) =>
      file !== 'transport.e2e.mjs' ||
      process.env.FORMA_TEST_TLS === '1' ||
      choose.some((name) => name.startsWith('transport')),
  )
  .filter(
    (file) =>
      file !== 'speech.e2e.ts' ||
      process.env.FORMA_TEST_SPEECH === '1' ||
      choose.some((name) => name.startsWith('speech')),
  )
  .sort()
if (!files.length) throw Error('No matching browser workflows. Pass a name such as planner or studio.')
const standalone = (file) => file.endsWith('.mjs') && file !== 'visual.e2e.mjs'
const server =
  local &&
  files.some((file) => !standalone(file)) &&
  spawn(process.execPath, bundle ? [bundle] : ['--import', 'tsx', 'server/index.ts'], {
    env: { ...env, PORT: port, HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
const failed = []
const start = Date.now()
try {
  if (server) {
    server.stdout.resume()
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw Error('Studio did not start')
      const ready = await fetch(url)
        .then(async (r) => {
          await r.body?.cancel()
          return r.ok
        })
        .catch(() => false)
      if (ready) break
      if (i === 99) throw Error('Studio did not become ready at ' + url)
      await delay(150)
    }
  }
  for (const [index, file] of files.entries()) {
    console.log('[' + (index + 1) + '/' + files.length + '] ' + file)
    const test = spawn(process.execPath, ['--import', 'tsx', 'tests/' + file], {
      stdio: 'inherit',
      env: { ...env, STUDIO_URL: standalone(file) ? '' : url },
    })
    if ((await once(test, 'exit'))[0] !== 0) {
      failed.push(file)
      if (process.env.TEST_FAIL_FAST === '1') break
    }
  }
} finally {
  if (server && server.exitCode === null) {
    server.kill()
    await once(server, 'exit')
  }
}
if (failed.length) throw Error('Failed browser workflows · ' + failed.join(', '))
console.log(
  'Passed ' + files.length + ' browser workflows in ' + Math.round((Date.now() - start) / 1000) + 's',
)
