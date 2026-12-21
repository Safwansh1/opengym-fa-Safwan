// The on-device Health Hub cache (lib/health-cache.js): last successful stand, merged
// writes, and every storage failure swallowed instead of breaking the app.
import { describe, it, expect } from 'vitest'
import { readHealthCache, writeHealthCache, hasHealthCache, parseHealthCache, cacheMatchesAccount, HEALTH_CACHE_KEY } from './health-cache.js'

const fakeStorage = () => {
  const m = new Map()
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    map: m
  }
}

describe('health cache', () => {
  it('round-trips overview and nutrition, merging writes', () => {
    const s = fakeStorage()
    expect(readHealthCache(s)).toBeNull()
    expect(hasHealthCache(s)).toBe(false)
    expect(writeHealthCache({ account: 'u1', overview: { daily: [] }, status: { account: 'u1' } }, { storage: s, now: 1000 })).toBe(true)
    expect(hasHealthCache(s)).toBe(true)
    const summary = { totals: { kcal: 420 } }
    expect(writeHealthCache({ nutrition: { day: '2026-12-20', summary } }, { storage: s, now: 2000 })).toBe(true)
    const c = readHealthCache(s)
    expect(c.savedAt).toBe(2000)
    expect(c.account).toBe('u1')
    expect(c.overview).toEqual({ daily: [] })
    expect(c.nutrition).toEqual({ day: '2026-12-20', summary })
  })

  it('ignores corrupt or shapeless entries', () => {
    expect(parseHealthCache('not json')).toBeNull()
    expect(parseHealthCache('{"savedAt":0}')).toBeNull()
    expect(parseHealthCache('{"savedAt":5}')).toBeNull()
    expect(parseHealthCache(null)).toBeNull()
    const s = fakeStorage()
    s.setItem(HEALTH_CACHE_KEY, '{broken')
    expect(readHealthCache(s)).toBeNull()
  })

  it('swallows quota and storage failures', () => {
    const throwing = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('quota') } }
    expect(readHealthCache(throwing)).toBeNull()
    expect(hasHealthCache(throwing)).toBe(false)
    expect(writeHealthCache({ overview: { daily: [] } }, { storage: throwing })).toBe(false)
    expect(writeHealthCache({ overview: { daily: [] } }, { storage: null })).toBe(false)
  })

  it('matches only its own account when both sides name one', () => {
    const c = { account: 'u1' }
    expect(cacheMatchesAccount(c, 'u1')).toBe(true)
    expect(cacheMatchesAccount(c, 'u2')).toBe(false)
    expect(cacheMatchesAccount(c, null)).toBe(true)
    expect(cacheMatchesAccount({ account: null }, 'u2')).toBe(true)
    expect(cacheMatchesAccount(null, 'u2')).toBe(true)
  })
})
