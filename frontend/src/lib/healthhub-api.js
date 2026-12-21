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

async function request(path, { method = 'GET', body = null } = {}, { fetchImpl = globalThis.fetch, apiBase = undefined, timeoutMs = 4000 } = {}) {
  const ra = remoteAuth()
  const headers = {
    ...(ra?.headers || {}),
    accept: 'application/json',
    ...(body != null ? { 'content-type': 'application/json' } : {})
  }
  // Short timeout: on the road the server is out of reach, and the screens must fall
  // back to cache/local data at once instead of hanging on a dead connection.
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = ctl && timeoutMs > 0 ? setTimeout(() => ctl.abort(), timeoutMs) : null
  let res
  try {
    res = await fetchImpl(healthHubUrl(path, apiBase), {
      method,
      headers,
      credentials: ra ? 'omit' : 'include',
      ...(ctl ? { signal: ctl.signal } : {}),
      ...(body != null ? { body: JSON.stringify(body) } : {})
    })
  } catch (e) {
    // No reachable server must never surface as the browser's raw fetch text
    // ("signal is aborted…", "Failed to fetch", "NetworkError", "Load failed"):
    // every network-shaped failure becomes the one clean offline error callers
    // fall back on silently.
    const msg = String(e?.message || '')
    if (e?.name === 'AbortError' || e instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(msg)) {
      throw Object.assign(new Error('Server nicht erreichbar (Offline)'), { code: 'offline' })
    }
    throw e
  } finally { if (timer) clearTimeout(timer) }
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
