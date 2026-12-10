/* The only bridge to the openGym core. The module never mounts data/: it asks the api, with the
 * same cookie or bearer the browser sent, who is signed in (GET /api/me) and, read only, what
 * their profile and strength workouts are (GET /api/data). A short cache keeps a tab that polls
 * from turning into a request storm; nothing here can write to the core. */
import { CONFIG } from './config.js'

const TTL = 20_000
const meCache = new Map()
const dataCache = new Map()

const headersOf = req => {
  const h = {}
  if (req?.headers?.cookie) h.cookie = req.headers.cookie
  if (req?.headers?.authorization) h.authorization = req.headers.authorization
  return h
}
const keyOf = req => (req?.headers?.cookie || '') + '|' + (req?.headers?.authorization || '')

function sweep(cache) {
  if (cache.size < 400) return
  const now = Date.now()
  for (const [k, v] of cache) if (v.exp < now) cache.delete(k)
}

export async function me(req) {
  const key = keyOf(req)
  if (!key.replace('|', '')) return null
  const hit = meCache.get(key)
  if (hit && hit.exp > Date.now()) return hit.user
  try {
    const res = await fetch(`${CONFIG.apiUrl}/api/me`, {
      headers: headersOf(req), signal: AbortSignal.timeout(8000)
    })
    const user = res.ok ? (await res.json()).user || null : null
    meCache.set(key, { exp: Date.now() + TTL, user })
    sweep(meCache)
    return user
  } catch {
    return null
  }
}

export async function state(req) {
  const key = keyOf(req)
  if (!key.replace('|', '')) return null
  const hit = dataCache.get(key)
  if (hit && hit.exp > Date.now()) return hit.state
  try {
    const res = await fetch(`${CONFIG.apiUrl}/api/data`, {
      headers: headersOf(req), signal: AbortSignal.timeout(15000)
    })
    if (!res.ok) return null
    const body = await res.json()
    const st = body.state || null
    dataCache.set(key, { exp: Date.now() + TTL, state: st })
    sweep(dataCache)
    return st
  } catch {
    return null
  }
}

/** A workout is stored with a calendar day `d` and epoch ms `start`/`end`. */
export const dayOfWorkout = w => (typeof w?.d === 'string' ? w.d : null)

/** Body weight in kg: the newest weigh-in, or null. */
export function latestWeight(st) {
  const list = Array.isArray(st?.bodyweight) ? st.bodyweight : []
  let best = null
  for (const b of list) {
    const w = Number(b?.w)
    if (!(w > 0) || typeof b?.d !== 'string') continue
    if (!best || b.d > best.d) best = { d: b.d, w }
  }
  return best
}

/** The profile facts the calorie engine reads, all optional. The core names sex `body`
 * (`S.body` is 'male' | 'female' in the app), so read that; `sex` is kept for callers that
 * already hand over a normalised object. */
export function profileOf(st) {
  const sex = ['female', 'male'].includes(st?.sex) ? st.sex
    : ['female', 'male'].includes(st?.body) ? st.body : null
  return {
    sex,
    birthYear: Number(st?.birthYear) > 0 ? Number(st.birthYear) : null,
    heightCm: Number(st?.heightCm) > 0 ? Number(st.heightCm) : null,
    tz: typeof st?.reminder?.tz === 'string' ? st.reminder.tz : null
  }
}
