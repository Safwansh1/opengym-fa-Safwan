// How the Health Hub screens reach their API — one place, used by HealthHub.jsx and
// StayFit.jsx. Paired from the phone, the base is the paired server (Tailscale/LAN)
// and auth rides in the Authorization/CF headers remoteAuth() carries, never cookies
// cross-origin. Unpaired (web build, or the sideload server.url mode) requests stay
// relative to the page origin with cookies, exactly as before. The old per-file
// relative fetches hit the bundled-assets origin in the local-first APK and were
// answered with index.html — the "server unreachable" bug this replaces.
import { remoteAuth } from './api.js'

function pageApiBase() {
  const p = (typeof location !== 'undefined' ? location.pathname : '/').replace(/[\\/]+/g, '/')
  return (p.slice(0, p.lastIndexOf('/') + 1) || '/').replace(/\/$/, '')
}

/** The URL for a module path ('overview?...'): absolute on the paired server, else relative. */
export function healthHubUrl(path, apiBase) {
  const ra = remoteAuth()
  const base = ra ? ra.base.replace(/\/+$/, '') : (apiBase ?? pageApiBase())
  return `${base}/health-hub/api/${path}`
}

async function request(path, { method = 'GET', body = null } = {}, { fetchImpl = globalThis.fetch, apiBase = undefined } = {}) {
  const ra = remoteAuth()
  const headers = {
    ...(ra?.headers || {}),
    accept: 'application/json',
    ...(body != null ? { 'content-type': 'application/json' } : {})
  }
  const res = await fetchImpl(healthHubUrl(path, apiBase), {
    method,
    headers,
    credentials: ra ? 'omit' : 'include',
    ...(body != null ? { body: JSON.stringify(body) } : {})
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`)
  return out
}

export function healthHubGet(path, opts = {}) {
  return request(path, { method: 'GET' }, opts)
}

export function healthHubSend(path, method, body, opts = {}) {
  return request(path, { method, body }, opts)
}
