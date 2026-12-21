/* Session check for every module request. The module has no login of its own: it forwards the
 * browser's cookie or the paired phone's bearer to the core's GET /api/me, and trusts only that
 * answer. One configured account (HEALTH_HUB_UID) owns the imports; a signed-in account that is
 * not that one is refused, so a second profile on the same server cannot read the health data. */
import { CONFIG } from './config.js'
import { me } from './core.js'

export async function user(req) {
  const u = await me(req)
  if (!u) return null
  if (CONFIG.uid && u.id !== CONFIG.uid) return null
  return u
}

/** The uid imports are stored under: the configured one, else the signed-in account. */
export const dataUid = u => CONFIG.uid || u?.id || null

/** A state-changing request must come from the app's own origin, like the core's CSRF guard.
 * A Bearer request (the paired phone calling from its bundled-assets origin) is exempt:
 * an Authorization header is not ambient credentials, so cross-site forgery cannot ride it. */
export function csrfOk(req) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true
  if (/^Bearer\s+/i.test(req.headers.authorization || '')) return true
  if (!CONFIG.origin) return true
  const origin = req.headers.origin
  const site = req.headers['sec-fetch-site']
  if (site === 'same-origin' || site === 'same-site' || site === 'none') return true
  if (!origin) return true
  return origin.replace(/\/+$/, '') === CONFIG.origin
}
