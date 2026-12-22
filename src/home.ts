export const home = {
  hosted: false,
  homeSignIn: false,
  providerName: 'single sign-on',
  oidcOnly: false,
  gated: false,
  signup: false,
  user: '',
  mediaModels: {} as Record<string,import('./sdk/media').Channels>,
  models: [] as string[],
  // The Agent Workspace project that receives problem reports, if one does.
  reportProject: '',
  // When the server last made its own backup.
  backup: undefined as { at: number; error: string } | undefined,
  assistantUsage:undefined as import('../server/usage').Usage|undefined,
}
export const localKey = () => (home.hosted ? 'local-' + home.user : 'local')
export async function request(path: string, data?: object) {
  const res = await fetch(
    '/api/' + path,
    data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forma': 'studio' },
          body: JSON.stringify(data),
        }
      : { cache: 'no-store' },
  )
  if (res.status === 401 && path !== 'login')
    throw Error('Session ended. Export your edits and sign in again.')
  const value = await res.json()
  if (!res.ok || value.error) throw Error(value.error || 'Unable to connect to studio.')
  return value
}
