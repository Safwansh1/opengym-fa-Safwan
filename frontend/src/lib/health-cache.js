// The Health Hub's last successful stand, kept on this phone (localStorage): the overview
// (and the status that came with it) plus the last Stay Fit nutrition summary. When the
// laptop server is unreachable, the Health screens render this instead of failing — with
// an "offline, last synced …" banner, never as if it were live. Health data at rest here
// is the same trust boundary as the rest of the app's local storage; writes are merged
// (an overview write keeps an older nutrition entry and vice versa), and every failure
// (quota, corrupt JSON, no storage) is swallowed — the cache must never break the app.

export const HEALTH_CACHE_KEY = 'gym_health_cache_v1'

const defaultStorage = () => {
  try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null }
}

const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)

/** The parsed cache entry, or null when absent, corrupt or not shaped like one. */
export function parseHealthCache(text) {
  try {
    const v = JSON.parse(String(text ?? ''))
    if (!isPlain(v) || !(Number(v.savedAt) > 0)) return null
    if (!isPlain(v.overview) && !isPlain(v.nutrition?.summary)) return null
    return {
      savedAt: Number(v.savedAt),
      account: typeof v.account === 'string' ? v.account : null,
      overview: isPlain(v.overview) ? v.overview : null,
      status: isPlain(v.status) ? v.status : null,
      nutrition: isPlain(v.nutrition?.summary) && typeof v.nutrition.day === 'string'
        ? { day: v.nutrition.day, summary: v.nutrition.summary } : null
    }
  } catch { return null }
}

/** The stored last stand, or null. */
export function readHealthCache(storage = defaultStorage()) {
  if (!storage) return null
  try { return parseHealthCache(storage.getItem(HEALTH_CACHE_KEY)) } catch { return null }
}

/** Whether a cache entry exists at all (cheap existence check for the tab gate; no parse). */
export function hasHealthCache(storage = defaultStorage()) {
  if (!storage) return false
  try { return !!storage.getItem(HEALTH_CACHE_KEY) } catch { return false }
}

/** Merge a fresh overview/status/nutrition into the stored stand. Returns success. */
export function writeHealthCache({ account = null, overview = null, status = null, nutrition = null } = {},
  { storage = defaultStorage(), now = Date.now() } = {}) {
  if (!storage || (!overview && !nutrition)) return false
  try {
    const prev = readHealthCache(storage)
    const next = {
      savedAt: now,
      account: account || status?.account || prev?.account || null,
      overview: overview || prev?.overview || null,
      status: status || prev?.status || null,
      nutrition: nutrition || prev?.nutrition || null
    }
    storage.setItem(HEALTH_CACHE_KEY, JSON.stringify(next))
    return true
  } catch { return false }
}

/** A cache may only stand in for its own account (when both sides name one). */
export function cacheMatchesAccount(cache, userId) {
  if (!cache || !userId) return true
  return !cache.account || cache.account === userId
}
