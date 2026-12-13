// Test-only TLS termination. Both ends are pinned to loopback, the
// certificate exists only in memory and no request contents are recorded.
import { createServer } from 'node:tls'
import { connect } from 'node:net'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'

export async function loopbackTLS(port) {
  const pem = execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:prime256v1',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      '-',
      '-out',
      '-',
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  )
  const live = new Set()
  const edge = createServer({ key: pem, cert: pem }, (downstream) => {
    const upstream = connect(port, '127.0.0.1')
    const finish = () => {
      downstream.destroy()
      upstream.destroy()
      live.delete(finish)
    }
    live.add(finish)
    for (const stream of [downstream, upstream]) {
      stream.on('error', finish)
      stream.on('close', finish)
    }
    downstream.pipe(upstream).pipe(downstream)
  })
  edge.listen(0, '127.0.0.1')
  await once(edge, 'listening')
  const disconnect = () => {
    for (const finish of live) finish()
  }
  return {
    url: 'https://127.0.0.1:' + edge.address().port,
    disconnect,
    close: () => {
      edge.close()
      disconnect()
    },
  }
}
