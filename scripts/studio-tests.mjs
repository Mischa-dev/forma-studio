import { spawn } from 'node:child_process'
import { once } from 'node:events'
const port = process.env.TEST_PORT || '34678'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:' + port
const local = !process.env.STUDIO_URL
const server =
  local &&
  spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    env: { ...process.env, PORT: port, HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
try {
  if (server)
    await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'exit').then(() => {
        throw new Error('Studio did not start')
      }),
    ])
  for (const suite of ['studio', 'library', 'recording', 'compact']) {
    const test = spawn(process.execPath, ['--import', 'tsx', 'tests/' + suite + '.e2e.ts'], {
      stdio: 'inherit',
      env: { ...process.env, STUDIO_URL: url },
    })
    if ((await once(test, 'exit'))[0] !== 0) throw new Error('Workflow failed in ' + suite)
  }
} finally {
  if (server) server.kill()
}
