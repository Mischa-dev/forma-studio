import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import * as client from 'openid-client'

// Explicit bindings can open existing accounts. Optional membership creates fresh accounts only.
// A matching email or username confers no access.
export function homeLogin(file: string | undefined) {
  if (!file) return
  const { issuer, origin, clientId, clientSecret, accounts, allowMembers } = JSON.parse(
    readFileSync(file, 'utf8'),
  )
  const url = new URL(issuer)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    new URL(origin).origin !== origin ||
    !origin.startsWith('https://') ||
    !clientId ||
    !clientSecret ||
    !accounts ||
    Array.isArray(accounts) ||
    typeof accounts !== 'object'
  )
    throw Error('Invalid Home configuration')
  const bindings = new Map<string, string>()
  for (const [subject, id] of Object.entries(accounts)) {
    if (!subject || typeof id !== 'string' || !id || [...bindings.values()].includes(id))
      throw Error('Invalid or duplicate Home account binding')
    bindings.set(subject, id)
  }
  const callback = origin + '/auth/oidc/callback'
  const pending = new Map<string, { state: string; nonce: string; verifier: string; expires: number }>()
  let provider: client.Configuration | undefined
  async function config() {
    if (!provider) {
      const c = await client.discovery(url, clientId, clientSecret, client.ClientSecretBasic(clientSecret), {
        timeout: 8,
      })
      client.enableNonRepudiationChecks(c)
      provider = c
    }
    return provider
  }
  const browserCookie = (id: string, seconds: number) =>
    '__Host-home-flow=' + id + '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + seconds

  return async (
    req: IncomingMessage,
    res: ServerResponse,
    admit: (id: string) => boolean,
    destination: string,
    join?: (iss: string, sub: string, suggested: unknown, reserved: Set<string>) => string,
  ) => {
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    const fail = () => {
      res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(
        '<title>Sign in</title><p>Home could not sign you in. Use your existing account or ask the owner to check your access.</p><a href="/">Back to sign in</a>',
      )
    }
    try {
      if (req.method !== 'GET') return fail()
      if (req.url === '/auth/oidc/start') {
        for (const [id, p] of pending) if (p.expires <= Date.now()) pending.delete(id)
        const c = await config()
        const id = client.randomState(),
          state = client.randomState()
        const nonce = client.randomNonce(),
          verifier = client.randomPKCECodeVerifier()
        const location = client.buildAuthorizationUrl(c, {
          scope: allowMembers === true ? 'openid profile' : 'openid',
          response_type: 'code',
          redirect_uri: callback,
          state,
          nonce,
          code_challenge_method: 'S256',
          code_challenge: await client.calculatePKCECodeChallenge(verifier),
        })
        if (pending.size >= 500) pending.delete(pending.keys().next().value!)
        pending.set(id, {
          state,
          nonce,
          verifier,
          expires: Date.now() + 600000,
        })
        res.writeHead(303, {
          Location: location.href,
          'Set-Cookie': browserCookie(id, 600),
        })
        return res.end()
      }
      const id = req.headers.cookie
        ?.split(/; */)
        .find((c) => c.startsWith('__Host-home-flow='))
        ?.split('=')[1]
      const p = id && pending.get(id)
      if (!id || !p || p.expires <= Date.now() || !req.url?.startsWith('/auth/oidc/callback?')) return fail()
      pending.delete(id)
      const tokens = await client.authorizationCodeGrant(await config(), new URL(origin + req.url), {
        expectedState: p.state,
        expectedNonce: p.nonce,
        pkceCodeVerifier: p.verifier,
        idTokenExpected: true,
      })
      const claims = tokens.claims()
      if (!claims?.sub || claims.iss !== issuer) return fail()
      const account =
        bindings.get(claims.sub) ??
        (allowMembers === true &&
          join?.(issuer, claims.sub, claims.preferred_username, new Set(bindings.values())))
      if (!account || !admit(account)) return fail()
      res.appendHeader('Set-Cookie', browserCookie('', 0))
      res.writeHead(303, { Location: destination })
      res.end()
    } catch {
      if (!res.headersSent) fail()
      else res.end()
    }
  }
}
